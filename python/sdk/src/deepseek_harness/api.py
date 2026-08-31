from __future__ import annotations

import uuid
from dataclasses import dataclass, field
from hashlib import sha256
from pathlib import Path
from typing import Callable, Literal

from .client import HarnessClient, HarnessConfig
from .errors import SdkProtocolError
from .models import JsonObject, Notification


RunQualityStatus = Literal["not-run", "incomplete", "inconclusive", "complete"]
RunQualityTerminalStatus = Literal["incomplete", "inconclusive", "complete"]


@dataclass(slots=True)
class RunQualityProjection:
    """One quality run projected from the durable event stream."""

    status: RunQualityTerminalStatus
    run_id: str
    verdict: str | None
    quality_score: float | None
    evidence_coverage: float | None
    blockers: list[str]
    stale_evidence_count: int
    open_conflict_count: int
    stop_reason: str | None
    attestation_present: bool


@dataclass(slots=True)
class RunQualitySummary:
    """Compact quality scorecard attached to every SDK run result."""

    status: RunQualityStatus
    runs: list[RunQualityProjection]


@dataclass(slots=True)
class DeepSeekHarnessConfig:
    """Configuration for launching the local DeepSeek Harness SDK runtime.

    The runtime inherits the caller's environment by default, so existing
    DEEPSEEK_API_KEY and DEEPSEEK_BASE_URL settings keep working. Use ``env`` to
    intentionally override or inject variables for a subprocess.
    """

    provider: str = "deepseek-official"
    model: str = "deepseek-v4-flash"
    max_tokens: int | None = None
    cwd: str | None = None
    runtime_cwd: str | None = None
    session_root: str | None = None
    cordis: str | None = None
    env: dict[str, str] = field(default_factory=dict)
    runtime_bin: str | None = None
    launch_args_override: tuple[str, ...] | None = None
    request_timeout_seconds: float | None = None
    shutdown_timeout_seconds: float | None = 1.0
    base_url: str | None = None
    api_key: str | None = None


@dataclass(slots=True)
class RunResult:
    session_id: str
    final_response: str
    finish_reason: str | None
    events: list[JsonObject]
    notifications: list[Notification]
    session_root: str | None = None
    quality: RunQualitySummary = field(default_factory=lambda: RunQualitySummary("not-run", []))


class DeepSeekHarness:
    """Reusable synchronous SDK for running DeepSeek Harness agent turns.

    The runtime subprocess starts lazily and remains owned by this instance
    across calls to :meth:`run`. Use the instance as a context manager, or call
    :meth:`close` explicitly when finished, so the subprocess is always reaped.
    """

    def __init__(self, config: DeepSeekHarnessConfig | None = None, **kwargs: object) -> None:
        if config is not None and kwargs:
            raise TypeError("pass either DeepSeekHarnessConfig or keyword options, not both")
        self.config = config or DeepSeekHarnessConfig(**kwargs)
        cwd = str(Path(self.config.cwd or Path.cwd()).resolve())
        runtime_cwd = str(Path(self.config.runtime_cwd).resolve()) if self.config.runtime_cwd is not None else cwd
        self._cwd = cwd
        env = dict(self.config.env)
        if self.config.session_root is not None:
            env["DSH_SESSION_ROOT"] = self.config.session_root
        if self.config.cordis is not None:
            env["DSH_CORDIS_CONFIG"] = self.config.cordis
        env["DSH_CWD"] = cwd
        if self.config.base_url is not None:
            env["DEEPSEEK_BASE_URL"] = self.config.base_url
        if self.config.api_key is not None:
            env["DEEPSEEK_API_KEY"] = self.config.api_key

        self._client = HarnessClient(
            HarnessConfig(
                runtime_bin=self.config.runtime_bin,
                launch_args_override=self.config.launch_args_override,
                cwd=runtime_cwd,
                env=env,
                request_timeout_seconds=self.config.request_timeout_seconds,
                shutdown_timeout_seconds=self.config.shutdown_timeout_seconds,
            )
        )
        self._initialized = False

    def __enter__(self) -> "DeepSeekHarness":
        self.start()
        return self

    def __exit__(self, _exc_type, _exc, _tb) -> None:
        self.close()

    @property
    def client(self) -> HarnessClient:
        return self._client

    def start(self) -> None:
        if self._initialized:
            return
        self._client.start()
        self._client.initialize(
            cwd=self._cwd,
            provider=self.config.provider,
            model=self.config.model,
            max_tokens=self.config.max_tokens,
        )
        self._initialized = True

    def close(self) -> None:
        self._client.close()
        self._initialized = False

    def start_session(self, session_id: str | None = None) -> "Session":
        self.start()
        return Session(self, session_id or f"session-{uuid.uuid4().hex}")

    def run(
        self,
        input: str | list[JsonObject],
        *,
        session_id: str | None = None,
        on_notification: Callable[[Notification], None] | None = None,
    ) -> RunResult:
        return self.start_session(session_id).run(input, on_notification=on_notification)


class Session:
    def __init__(self, harness: DeepSeekHarness, session_id: str) -> None:
        self.harness = harness
        self.id = session_id

    def run(
        self,
        input: str | list[JsonObject],
        *,
        on_notification: Callable[[Notification], None] | None = None,
    ) -> RunResult:
        content_blocks = normalize_input(input)
        notifications: list[Notification] = []
        events: list[JsonObject] = []

        def collect(notification: Notification) -> None:
            notifications.append(notification)
            if on_notification is not None:
                on_notification(notification)
            if (
                notification.method == "session.event"
                and notification.payload.get("sessionId") == self.id
            ):
                event = notification.payload.get("event")
                if isinstance(event, dict):
                    events.append(event)

        with self.harness.client.subscribe_session_notifications(self.id) as subscription:
            message_id = self.harness.client.session_prompt(
                self.id,
                content_blocks,
                notification_subscription=subscription,
            )

            received = False
            while True:
                notification = subscription.next()
                if not received:
                    if not _is_inbox_receipt(notification, self.id, message_id):
                        continue
                    received = True
                collect(notification)
                if (
                    notification.method == "session.status"
                    and notification.payload.get("sessionId") == self.id
                    and notification.payload.get("status") == "idle"
                ):
                    break

        return RunResult(
            session_id=self.id,
            final_response=final_response(events),
            finish_reason=finish_reason(events),
            events=events,
            notifications=notifications,
            session_root=self.harness.config.session_root,
            quality=project_quality(events),
        )


def _is_inbox_receipt(notification: Notification, session_id: str, message_id: str) -> bool:
    if notification.method != "session.event" or notification.payload.get("sessionId") != session_id:
        return False
    event = notification.payload.get("event")
    if not isinstance(event, dict) or event.get("type") != "agent/inbox/spliced":
        return False
    data = event.get("data")
    inserted = data.get("inserted") if isinstance(data, dict) else None
    return isinstance(inserted, list) and any(
        isinstance(message, dict) and message.get("id") == message_id for message in inserted
    )


def normalize_input(input: str | list[JsonObject]) -> list[JsonObject]:
    if isinstance(input, str):
        return [{"type": "text", "text": input}]
    return input


@dataclass(slots=True)
class _MutableQualityRun:
    run_id: str
    goal: str | None = None
    goal_id: str | None = None
    goal_revision: int | None = None
    revision_epoch: int = 0
    workspace_revision: str | None = None
    contract: JsonObject | None = None
    capabilities: JsonObject | None = None
    claims: dict[str, JsonObject] = field(default_factory=dict)
    stale_claim_ids: set[str] = field(default_factory=set)
    observations: dict[str, JsonObject] = field(default_factory=dict)
    stale_observation_ids: set[str] = field(default_factory=set)
    criteria: dict[str, JsonObject] = field(default_factory=dict)
    evidence: dict[str, JsonObject] = field(default_factory=dict)
    conflicts: dict[str, JsonObject] = field(default_factory=dict)
    critics: dict[str, JsonObject] = field(default_factory=dict)
    rounds: dict[int, JsonObject] = field(default_factory=dict)
    artifact_review: JsonObject | None = None
    verdict: str | None = None
    quality_score: float | None = None
    evidence_coverage: float | None = None
    blockers: list[str] = field(default_factory=list)
    evidence_freshness: dict[str, bool] = field(default_factory=dict)
    conflict_status: dict[str, str] = field(default_factory=dict)
    stop_reason: str | None = None
    arbitration: JsonObject | None = None
    attestation: JsonObject | None = None
    invalidated: bool = False


def project_quality(events: list[JsonObject]) -> RunQualitySummary:
    """Project quality lifecycle records without trusting rendered output."""
    runs: dict[str, _MutableQualityRun] = {}
    fact_events_after_arbitration = {
        "quality/claim",
        "quality/observation",
        "quality/criterion",
        "quality/evidence",
        "quality/conflict",
        "quality/critic",
        "quality/round",
        "quality/artifact-review",
    }
    for event in events:
        event_type = event.get("type")
        if not isinstance(event_type, str) or not event_type.startswith("quality/"):
            continue
        data_value = event.get("data")
        data = data_value if isinstance(data_value, dict) else {}
        run_id = data.get("runId")
        if event_type == "quality/run-start" and isinstance(run_id, str):
            if run_id in runs:
                runs[run_id].invalidated = True
            else:
                run = _MutableQualityRun(run_id)
                goal = data.get("goal")
                goal_id = data.get("goalId")
                goal_revision = data.get("goalRevision")
                workspace_revision = data.get("workspaceRevision")
                contract = data.get("contract")
                capabilities = data.get("capabilities")
                run.goal = goal if isinstance(goal, str) and goal.strip() else None
                run.goal_id = goal_id if isinstance(goal_id, str) and goal_id.strip() else None
                run.goal_revision = goal_revision if isinstance(goal_revision, int) and not isinstance(goal_revision, bool) else None
                run.workspace_revision = workspace_revision if isinstance(workspace_revision, str) and workspace_revision.strip() else None
                run.contract = contract if isinstance(contract, dict) else None
                run.capabilities = capabilities if isinstance(capabilities, dict) else None
                if run.goal is None or run.workspace_revision is None or run.contract is None or run.capabilities is None:
                    run.invalidated = True
                criteria = run.contract.get("criteria") if run.contract is not None else None
                if not isinstance(criteria, list):
                    run.invalidated = True
                else:
                    for criterion in criteria:
                        if isinstance(criterion, dict) and isinstance(criterion.get("id"), str):
                            run.criteria[criterion["id"]] = criterion
                        else:
                            run.invalidated = True
                runs[run_id] = run
            continue
        if not isinstance(run_id, str):
            continue
        run = runs.get(run_id)
        if run is None:
            continue
        if event_type in fact_events_after_arbitration and run.arbitration is not None:
            run.invalidated = True
        if event_type == "quality/claim":
            claim_value = data.get("claim")
            claim = claim_value if isinstance(claim_value, dict) else None
            claim_id = claim.get("id") if claim is not None else None
            if claim is None or not isinstance(claim_id, str) or claim_id in run.claims:
                run.invalidated = True
            else:
                run.claims[claim_id] = claim
            run.arbitration = None
            run.attestation = None
        elif event_type == "quality/observation":
            observation_value = data.get("observation")
            observation = observation_value if isinstance(observation_value, dict) else None
            observation_id = observation.get("id") if observation is not None else None
            if observation is None or not isinstance(observation_id, str) or observation_id in run.observations:
                run.invalidated = True
            else:
                run.observations[observation_id] = observation
            run.arbitration = None
            run.attestation = None
        elif event_type == "quality/revision":
            run.evidence_freshness = {key: False for key in run.evidence_freshness}
            run.stale_claim_ids.update(run.claims)
            run.stale_observation_ids.update(run.observations)
            for evidence in run.evidence.values():
                evidence["freshness"] = "stale"
            run.conflict_status.clear()
            run.conflicts.clear()
            run.arbitration = None
            run.attestation = None
            run.stop_reason = None
            run.revision_epoch += 1
            workspace_revision = data.get("workspaceRevision")
            capabilities = data.get("capabilities")
            if isinstance(workspace_revision, str) and workspace_revision.strip() and isinstance(capabilities, dict):
                run.workspace_revision = workspace_revision
                run.capabilities = capabilities
            else:
                run.invalidated = True
            run.rounds.clear()
            run.artifact_review = None
            run.critics.clear()
        elif event_type == "quality/criterion":
            criterion_value = data.get("criterion")
            criterion = criterion_value if isinstance(criterion_value, dict) else None
            criterion_id = criterion.get("id") if criterion is not None else None
            if criterion is None or not isinstance(criterion_id, str):
                run.invalidated = True
            else:
                previous = run.criteria.get(criterion_id)
                if previous is not None and previous != criterion:
                    justification = data.get("justification")
                    if not isinstance(justification, str) or not justification.strip():
                        run.invalidated = True
                    run.stale_claim_ids.update(run.claims)
                    run.stale_observation_ids.update(run.observations)
                    for evidence in run.evidence.values():
                        evidence["freshness"] = "stale"
                    run.critics.clear()
                    run.rounds.clear()
                run.criteria[criterion_id] = criterion
                if run.contract is not None:
                    run.contract = {**run.contract, "criteria": list(run.criteria.values())}
            run.arbitration = None
            run.attestation = None
        elif event_type == "quality/evidence":
            evidence_value = data.get("evidence")
            evidence = evidence_value if isinstance(evidence_value, dict) else {}
            evidence_id = evidence.get("id")
            freshness = evidence.get("freshness")
            if isinstance(evidence_id, str):
                if evidence_id in run.evidence:
                    run.invalidated = True
                else:
                    run.evidence[evidence_id] = dict(evidence)
                run.evidence_freshness[evidence_id] = freshness == "fresh"
            else:
                run.invalidated = True
            run.arbitration = None
            run.attestation = None
        elif event_type == "quality/conflict":
            conflict_value = data.get("conflict")
            conflict = conflict_value if isinstance(conflict_value, dict) else {}
            conflict_id = conflict.get("id")
            status = conflict.get("status")
            if isinstance(conflict_id, str) and status in {"open", "resolved"}:
                if conflict_id in run.conflicts and run.conflicts[conflict_id] != conflict:
                    run.invalidated = True
                run.conflicts[conflict_id] = conflict
                run.conflict_status[conflict_id] = status
            else:
                run.invalidated = True
            run.arbitration = None
            run.attestation = None
        elif event_type == "quality/critic":
            critic_value = data.get("critic")
            critic = critic_value if isinstance(critic_value, dict) else {}
            critic_id = critic.get("id")
            if isinstance(critic_id, str):
                if critic_id in run.critics:
                    run.invalidated = True
                run.critics[critic_id] = critic
            else:
                run.invalidated = True
            run.arbitration = None
            run.attestation = None
        elif event_type == "quality/round":
            metrics_value = data.get("metrics")
            metrics = metrics_value if isinstance(metrics_value, dict) else {}
            round_number = metrics.get("round")
            if isinstance(round_number, int) and not isinstance(round_number, bool):
                if round_number in run.rounds:
                    run.invalidated = True
                run.rounds[round_number] = metrics
            else:
                run.invalidated = True
            run.arbitration = None
            run.attestation = None
        elif event_type == "quality/artifact-review":
            review_value = data.get("review")
            review = review_value if isinstance(review_value, dict) else None
            if review is None:
                run.invalidated = True
            else:
                run.artifact_review = review
            run.arbitration = None
            run.attestation = None
        elif event_type == "quality/arbitration":
            result_value = data.get("result")
            result = result_value if isinstance(result_value, dict) else {}
            if run.arbitration is not None:
                run.invalidated = True
            run.arbitration = result
            verdict = result.get("verdict")
            if isinstance(verdict, str):
                run.verdict = verdict
            quality_score = result.get("qualityScore")
            run.quality_score = quality_score if isinstance(quality_score, (int, float)) and not isinstance(quality_score, bool) else None
            evidence_coverage = result.get("evidenceCoverage")
            run.evidence_coverage = evidence_coverage if isinstance(evidence_coverage, (int, float)) and not isinstance(evidence_coverage, bool) else None
            blockers = result.get("blockers")
            run.blockers = [item for item in blockers if isinstance(item, str)] if isinstance(blockers, list) else []
        elif event_type == "quality/attestation":
            attestation_value = data.get("attestation")
            if run.attestation is not None or not isinstance(attestation_value, dict):
                run.invalidated = True
            run.attestation = attestation_value if isinstance(attestation_value, dict) else None
        elif event_type == "quality/stop":
            reason = data.get("reason")
            if run.stop_reason is not None:
                run.invalidated = True
            run.stop_reason = reason if isinstance(reason, str) else None
            if run.stop_reason is None:
                run.invalidated = True

    projections: list[RunQualityProjection] = []
    for run in runs.values():
        attestation_valid = _quality_attestation_is_valid(run)
        completable = run.stop_reason in {"COMPLETED", "QUALITY_BAR_REACHED"}
        status: RunQualityTerminalStatus = (
            "incomplete" if run.stop_reason is None
            else "complete" if completable and attestation_valid
            else "inconclusive"
        )
        projections.append(RunQualityProjection(
            status=status,
            run_id=run.run_id,
            verdict=run.verdict,
            quality_score=run.quality_score,
            evidence_coverage=run.evidence_coverage,
            blockers=list(run.blockers),
            stale_evidence_count=sum(not fresh for fresh in run.evidence_freshness.values()),
            open_conflict_count=sum(status == "open" for status in run.conflict_status.values()),
            stop_reason=run.stop_reason,
            attestation_present=run.attestation is not None and attestation_valid,
        ))
    status: RunQualityStatus = (
        "not-run" if not projections
        else "inconclusive" if any(run.status == "inconclusive" for run in projections)
        else "incomplete" if any(run.status == "incomplete" for run in projections)
        else "complete"
    )
    return RunQualitySummary(status=status, runs=projections)


def _stable_json(value: object) -> str:
    """Serialize JSON-compatible quality facts with the TypeScript key order."""
    if value is None:
        return "null"
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, int):
        return str(value)
    if isinstance(value, float):
        if value != value or value in {float("inf"), float("-inf")}:
            raise ValueError("quality state contains a non-finite number")
        if value.is_integer():
            return str(int(value))
        return json.dumps(value, ensure_ascii=False, separators=(",", ":"))
    if isinstance(value, str):
        return json.dumps(value, ensure_ascii=False, separators=(",", ":"))
    if isinstance(value, (list, tuple)):
        return "[" + ",".join(_stable_json(item) for item in value) + "]"
    if isinstance(value, dict):
        items = []
        for key in sorted(value):
            items.append(_stable_json(str(key)) + ":" + _stable_json(value[key]))
        return "{" + ",".join(items) + "}"
    raise ValueError(f"quality state contains unsupported value {type(value).__name__}")


def _quality_hash(value: object) -> str:
    return sha256(_stable_json(value).encode("utf-8")).hexdigest()


def _is_current_quality_evidence(evidence: JsonObject, revision: str) -> bool:
    return evidence.get("freshness") == "fresh" and evidence.get("workspaceRevision") == revision


def _detected_quality_conflicts(run: _MutableQualityRun) -> list[JsonObject]:
    """Mirror the blocking conflict classes needed for attestation replay."""
    criteria = set(run.criteria)
    revision = run.workspace_revision
    if revision is None:
        return []
    evidence = list(run.evidence.values())
    current_methods = {
        (criterion_id, evidence_item.get("evidenceType"))
        for evidence_item in evidence
        if _is_current_quality_evidence(evidence_item, revision)
        for criterion_id in evidence_item.get("criterionIds", [])
        if isinstance(criterion_id, str)
    }
    conflicts: list[JsonObject] = []
    emitted: set[str] = set()

    def emit(
        conflict_id: str,
        criterion_id: str,
        evidence_ids: list[str],
        conflict_type: str,
        description: str,
        blocking: bool,
    ) -> None:
        if conflict_id in emitted:
            return
        emitted.add(conflict_id)
        conflicts.append({
            "id": conflict_id,
            "criterionId": criterion_id,
            "evidenceIds": evidence_ids,
            "type": conflict_type,
            "status": "open",
            "blocking": blocking,
            "description": description,
        })

    by_criterion: dict[str, list[JsonObject]] = {}
    for evidence_item in evidence:
        evidence_id = evidence_item.get("id")
        evidence_id_text = evidence_id if isinstance(evidence_id, str) else "<invalid>"
        producer = evidence_item.get("producer")
        evidence_revision = evidence_item.get("workspaceRevision")
        generated_at = evidence_item.get("generatedAt")
        if (
            not isinstance(producer, str)
            or not producer.strip()
            or not isinstance(evidence_revision, str)
            or not evidence_revision.strip()
            or not isinstance(generated_at, int)
            or isinstance(generated_at, bool)
            or generated_at < 0
        ):
            criterion_ids = evidence_item.get("criterionIds")
            first_criterion = criterion_ids[0] if isinstance(criterion_ids, list) and criterion_ids and isinstance(criterion_ids[0], str) else "__run__"
            emit(
                f"provenance:{evidence_id_text}",
                first_criterion,
                [evidence_id_text],
                "missing_provenance",
                "Evidence is missing a producer, workspace revision, or valid generation timestamp.",
                True,
            )
        criterion_ids = evidence_item.get("criterionIds")
        if not isinstance(criterion_ids, list):
            continue
        for criterion_id_value in criterion_ids:
            if not isinstance(criterion_id_value, str):
                continue
            by_criterion.setdefault(criterion_id_value, []).append(evidence_item)
            if criterion_id_value not in criteria:
                emit(
                    f"scope:{evidence_id_text}:{criterion_id_value}",
                    criterion_id_value,
                    [evidence_id_text],
                    "scope_mismatch",
                    f"Evidence cites unknown criterion {criterion_id_value}.",
                    True,
                )
            if evidence_item.get("freshness") == "stale" or evidence_revision != revision:
                has_replacement = (criterion_id_value, evidence_item.get("evidenceType")) in current_methods
                emit(
                    f"stale:{evidence_id_text}:{criterion_id_value}",
                    criterion_id_value,
                    [evidence_id_text],
                    "stale_evidence",
                    f"Evidence was produced for workspace revision {evidence_revision}, not {revision}.",
                    not has_replacement,
                )
            artifact_review = run.artifact_review
            artifact = artifact_review.get("artifact") if isinstance(artifact_review, dict) else None
            artifact_hash = artifact.get("hash") if isinstance(artifact, dict) else None
            evidence_hash = evidence_item.get("artifactHash")
            if (
                isinstance(artifact_hash, str)
                and _is_current_quality_evidence(evidence_item, revision)
                and isinstance(evidence_hash, str)
                and evidence_hash != artifact_hash
            ):
                emit(
                    f"artifact-revision:{evidence_id_text}:{criterion_id_value}",
                    criterion_id_value,
                    [evidence_id_text],
                    "artifact_revision_mismatch",
                    f"Evidence cites artifact revision {evidence_hash}, not {artifact_hash}.",
                    True,
                )

    for criterion_id, records in by_criterion.items():
        passes = [record for record in records if _is_current_quality_evidence(record, revision) and record.get("result") == "pass"]
        failures = [record for record in records if _is_current_quality_evidence(record, revision) and record.get("result") == "fail"]
        if passes and failures:
            pass_id = passes[0].get("id")
            failure_id = failures[0].get("id")
            if isinstance(pass_id, str) and isinstance(failure_id, str):
                emit(
                    f"contradiction:{criterion_id}:{pass_id}:{failure_id}",
                    criterion_id,
                    [pass_id, failure_id],
                    "contradictory_verdict",
                    "Current evidence contains both pass and fail verdicts for the same criterion.",
                    True,
                )

    artifacts: dict[str, tuple[str, str, str]] = {}
    for evidence_item in evidence:
        if not _is_current_quality_evidence(evidence_item, revision):
            continue
        evidence_id = evidence_item.get("id")
        criterion_ids = evidence_item.get("criterionIds")
        artifact_values = evidence_item.get("artifacts")
        if not isinstance(evidence_id, str) or not isinstance(criterion_ids, list) or not isinstance(artifact_values, list):
            continue
        criterion_id = criterion_ids[0] if criterion_ids and isinstance(criterion_ids[0], str) else "__run__"
        for artifact_value in artifact_values:
            if not isinstance(artifact_value, dict):
                continue
            artifact_id = artifact_value.get("artifactId")
            artifact_hash = artifact_value.get("hash")
            if not isinstance(artifact_id, str) or not isinstance(artifact_hash, str):
                continue
            previous = artifacts.get(artifact_id)
            if previous is not None and previous[0] != artifact_hash:
                emit(
                    f"artifact:{artifact_id}:{previous[0]}:{artifact_hash}",
                    criterion_id,
                    [previous[1], evidence_id],
                    "artifact_revision_mismatch",
                    f"Artifact {artifact_id} was cited with multiple hashes in the same quality run.",
                    True,
                )
            elif previous is None:
                artifacts[artifact_id] = (artifact_hash, evidence_id, criterion_id)
    return conflicts


def _quality_conflicts(run: _MutableQualityRun) -> list[JsonObject]:
    """Merge detected conflicts before explicit records, preserving blockers."""
    merged: dict[str, JsonObject] = {}
    for conflict in _detected_quality_conflicts(run):
        conflict_id = conflict.get("id")
        if isinstance(conflict_id, str):
            merged[conflict_id] = conflict
    for conflict in run.conflicts.values():
        conflict_id = conflict.get("id")
        if not isinstance(conflict_id, str):
            continue
        existing = merged.get(conflict_id)
        if isinstance(existing, dict) and existing.get("status") == "open" and existing.get("blocking") is True:
            continue
        merged[conflict_id] = conflict
    return list(merged.values())


def _quality_criterion_results(run: _MutableQualityRun, conflicts: list[JsonObject]) -> list[JsonObject]:
    """Derive criterion results from current evidence rather than statuses in input."""
    revision = run.workspace_revision
    if revision is None:
        return []
    results: list[JsonObject] = []
    evidence = list(run.evidence.values())
    for criterion in run.criteria.values():
        criterion_id = criterion.get("id")
        if not isinstance(criterion_id, str):
            continue
        related = [
            conflict for conflict in conflicts
            if conflict.get("criterionId") == criterion_id
            and conflict.get("status") == "open"
            and conflict.get("blocking") is True
        ]
        current = [
            item for item in evidence
            if criterion_id in item.get("criterionIds", [])
            and _is_current_quality_evidence(item, revision)
        ]
        evidence_ids = [item["id"] for item in current if isinstance(item.get("id"), str)]
        if related:
            status = "blocked"
            reason = related[0].get("description") if isinstance(related[0].get("description"), str) else "Evidence conflict blocks this criterion."
        elif any(item.get("result") == "fail" for item in current):
            status = "fail"
            reason = "Current evidence contains a failure."
        else:
            required_methods = criterion.get("requiredEvidence")
            required_methods = required_methods if isinstance(required_methods, list) else []
            missing = any(not any(item.get("evidenceType") == method and item.get("result") == "pass" for item in current) for method in required_methods)
            if missing:
                has_stale = any(
                    criterion_id in item.get("criterionIds", [])
                    and (item.get("freshness") == "stale" or item.get("workspaceRevision") != revision)
                    for item in evidence
                )
                status = "stale" if has_stale else "partial" if any(item.get("result") in {"partial", "unknown"} for item in current) else "unverified"
                reason = "Required evidence is stale." if has_stale else "One or more required evidence methods are missing a pass."
            elif not current:
                status = "unverified"
                reason = "No current evidence was recorded."
            elif any(item.get("result") in {"partial", "unknown"} for item in current):
                status = "partial"
                reason = "Current evidence is partial or unknown."
            else:
                status = "pass"
                reason = "Every required evidence method has a current pass."
        results.append({"criterionId": criterion_id, "status": status, "evidenceIds": evidence_ids, "reason": reason})
    return results


def _quality_snapshot_state_hash(run: _MutableQualityRun) -> str | None:
    """Recompute the same folded fact hash used by the TypeScript runtime."""
    if run.goal is None or run.workspace_revision is None or run.contract is None or run.capabilities is None:
        return None
    conflicts = _quality_conflicts(run)
    criterion_results = _quality_criterion_results(run, conflicts)
    result_by_id = {item.get("criterionId"): item.get("status") for item in criterion_results}
    criteria = [
        {**criterion, "status": result_by_id.get(criterion.get("id"), "unverified")}
        for criterion in run.criteria.values()
    ]
    state: JsonObject = {
        "runId": run.run_id,
        "goal": run.goal,
        "revisionEpoch": run.revision_epoch,
        "workspaceRevision": run.workspace_revision,
        "contract": run.contract,
        "capabilities": run.capabilities,
        "claims": list(run.claims.values()),
        "staleClaimIds": [claim_id for claim_id in run.claims if claim_id in run.stale_claim_ids],
        "observations": list(run.observations.values()),
        "staleObservationIds": [observation_id for observation_id in run.observations if observation_id in run.stale_observation_ids],
        "criteria": criteria,
        "evidence": list(run.evidence.values()),
        "conflicts": conflicts,
        "critics": list(run.critics.values()),
        "rounds": list(run.rounds.values()),
        "artifactReview": run.artifact_review,
    }
    if run.goal_id is not None:
        state["goalId"] = run.goal_id
    if run.goal_revision is not None:
        state["goalRevision"] = run.goal_revision
    try:
        return _quality_hash(state)
    except (TypeError, ValueError):
        return None


def _quality_round_score(value: float) -> float:
    return int(value * 100 + 0.5) / 100


def _quality_expected_arbitration(run: _MutableQualityRun) -> JsonObject | None:
    """Derive the completion-relevant arbitration fields for SDK verification."""
    if run.workspace_revision is None or run.contract is None:
        return None
    conflicts = _quality_conflicts(run)
    criteria = list(run.criteria.values())
    criterion_results = _quality_criterion_results(run, conflicts)
    required = [criterion for criterion in criteria if criterion.get("required") is True]
    required_ids = {criterion.get("id") for criterion in required}
    required_results = [result for result in criterion_results if result.get("criterionId") in required_ids]
    advisories = [result for result in criterion_results if result.get("criterionId") not in required_ids]
    evidence = list(run.evidence.values())
    current_evidence = [item for item in evidence if _is_current_quality_evidence(item, run.workspace_revision)]
    evidence_ids = [item["id"] for item in current_evidence if isinstance(item.get("id"), str)]
    open_blocking_conflicts = [conflict for conflict in conflicts if conflict.get("status") == "open" and conflict.get("blocking") is True]
    conflict_ids = [item["id"] for item in open_blocking_conflicts if isinstance(item.get("id"), str)]
    current_critics = [
        critic for critic in run.critics.values()
        if critic.get("workspaceRevision") == run.workspace_revision
        and isinstance(critic.get("evidenceIds"), list)
        and all(item in evidence_ids for item in critic["evidenceIds"])
    ]
    evidence_producers = {item.get("producer") for item in current_evidence}
    independent_passes = [
        critic for critic in current_critics
        if critic.get("independent") is True
        and critic.get("result") == "pass"
        and critic.get("producer") not in evidence_producers
    ]
    blockers: list[str] = []
    unresolved_risks = [
        f"{result.get('criterionId')}: {result.get('reason')}"
        for result in criterion_results
        if result.get("status") != "pass"
    ]
    for conflict in open_blocking_conflicts:
        blockers.append(f"conflict {conflict.get('id')}: {conflict.get('description')}")
    finding_ids: list[str] = []
    for critic in current_critics:
        findings = critic.get("findings")
        if not isinstance(findings, list):
            continue
        for finding in findings:
            if isinstance(finding, dict) and finding.get("blocking") is True and finding.get("resolved") is not True:
                finding_id = finding.get("id")
                if isinstance(finding_id, str):
                    finding_ids.append(finding_id)
                    blockers.append(f"critic {finding_id}: {finding.get('description')}")
    review = run.artifact_review
    if review is None:
        blockers.append("final artifact review is missing")
    score_record = review.get("score") if isinstance(review, dict) else None
    if review is not None and (not isinstance(score_record, dict) or score_record.get("complete") is not True):
        blockers.append("artifact score has unreviewed dimensions")
    if review is not None and isinstance(score_record, dict):
        artifact_score = score_record.get("overall")
        perceptual_scores = [
            review.get("firstImpression", {}).get("score") if isinstance(review.get("firstImpression"), dict) else None,
            review.get("delight", {}).get("score") if isinstance(review.get("delight"), dict) else None,
        ]
        perceptual_scores = [score for score in perceptual_scores if isinstance(score, (int, float)) and not isinstance(score, bool)]
        if isinstance(artifact_score, (int, float)) and not isinstance(artifact_score, bool) and perceptual_scores:
            artifact_score = _quality_round_score((artifact_score + sum(perceptual_scores) / len(perceptual_scores)) / 2)
    else:
        artifact_score = None
    minimum_score = run.contract.get("minimumScore")
    if isinstance(minimum_score, (int, float)) and not isinstance(minimum_score, bool) and (artifact_score is None or artifact_score < minimum_score):
        blockers.append(f"artifact score is below the minimum {minimum_score}")
    required_roles = run.contract.get("requiredCriticRoles")
    producer_ids: set[str] = set()
    for critic in independent_passes:
        producer = critic.get("producer")
        if isinstance(producer, str):
            if producer in producer_ids:
                blockers.append(f"independent critic producer {producer} supplied multiple sign-offs")
            producer_ids.add(producer)
    if isinstance(required_roles, list):
        for role in required_roles:
            if not any(critic.get("role") == role for critic in independent_passes):
                blockers.append(f"required independent critic role {role} is missing")
    elif not independent_passes:
        blockers.append("an independent critic sign-off is missing")
    if any(result.get("status") == "fail" for result in required_results):
        verdict = "FAIL"
    elif any(result.get("status") != "pass" for result in required_results) or open_blocking_conflicts or blockers:
        verdict = "BLOCKED"
    elif any(result.get("status") != "pass" for result in advisories) or any(critic.get("result") != "pass" for critic in current_critics):
        verdict = "CONDITIONAL_PASS"
    else:
        verdict = "PASS"
    required_pass_count = sum(result.get("status") == "pass" for result in required_results)
    evidence_coverage = _quality_round_score(required_pass_count / len(required)) if required else 1
    criterion_score = sum({"pass": 100, "partial": 50, "unverified": 0, "stale": 0, "blocked": 0, "fail": 0}.get(result.get("status"), 0) for result in criterion_results) / len(criterion_results) if criterion_results else 0
    quality_score = _quality_round_score(criterion_score if review is None or artifact_score is None else (criterion_score + artifact_score) / 2)
    return {
        "verdict": verdict,
        "criterionResults": criterion_results,
        "qualityScore": quality_score,
        "evidenceCoverage": evidence_coverage,
        "evidenceIds": evidence_ids,
        "conflictIds": conflict_ids,
        "findingIds": finding_ids,
        "unresolvedRisks": unresolved_risks,
        "blockers": blockers,
        "requestedBlockers": [],
        "criticSignoffs": [critic["id"] for critic in current_critics if critic.get("result") == "pass" and isinstance(critic.get("id"), str)],
        "arbiterDecision": f"{verdict} derived from {len(required)} required criteria, {len(evidence)} evidence records, and {len(conflicts)} conflicts at workspace revision {run.workspace_revision}",
    }


def _quality_attestation_is_valid(run: _MutableQualityRun) -> bool:
    """Require a recomputable, current attestation before reporting complete."""
    if run.invalidated or run.arbitration is None or run.attestation is None:
        return False
    arbitration = run.arbitration
    attestation = run.attestation
    state_hash = _quality_snapshot_state_hash(run)
    expected = _quality_expected_arbitration(run)
    if state_hash is None or expected is None:
        return False
    if attestation.get("qualityRunId") != run.run_id or attestation.get("stopReason") != run.stop_reason:
        return False
    if attestation.get("arbiterVersion") != "dsh-quality-arbiter/v2":
        return False
    if arbitration.get("verdict") not in {"PASS", "CONDITIONAL_PASS"}:
        return False
    for field_name in (
        "verdict", "criterionResults", "qualityScore", "evidenceCoverage", "evidenceIds",
        "conflictIds", "findingIds", "unresolvedRisks", "blockers", "requestedBlockers",
        "criticSignoffs", "arbiterDecision",
    ):
        if arbitration.get(field_name) != expected.get(field_name):
            return False
    if attestation.get("verdict") != arbitration.get("verdict") or attestation.get("qualityScore") != arbitration.get("qualityScore"):
        return False
    if not _same_list_field(attestation, arbitration, "criterionResults"):
        return False
    for field_name in ("evidenceIds", "conflictIds", "findingIds", "unresolvedRisks", "blockers", "criticSignoffs"):
        if not _same_list_field(attestation, arbitration, field_name):
            return False
    if arbitration.get("blockers") != [] or arbitration.get("conflictIds") != []:
        return False
    if attestation.get("goal") != run.goal or attestation.get("workspaceRevision") != run.workspace_revision:
        return False
    if attestation.get("sourceStateHash") != state_hash:
        return False
    if run.contract is None or attestation.get("criterionSetRevision") != _quality_hash(run.contract.get("criteria", [])):
        return False
    review_artifact = run.artifact_review.get("artifact") if isinstance(run.artifact_review, dict) else None
    artifact_hash = review_artifact.get("hash") if isinstance(review_artifact, dict) else None
    if attestation.get("artifactRevision") != artifact_hash:
        return False
    for field_name in ("attestationId", "goal", "workspaceRevision", "criterionSetRevision", "sourceStateHash", "arbiterDecision"):
        value = attestation.get(field_name)
        if not isinstance(value, str) or not value.strip():
            return False
    evidence_ids = attestation.get("evidenceIds")
    return isinstance(evidence_ids, list) and all(run.evidence_freshness.get(item) is True for item in evidence_ids if isinstance(item, str)) and all(isinstance(item, str) for item in evidence_ids)


def _same_list_field(left: JsonObject, right: JsonObject, field_name: str) -> bool:
    left_value = left.get(field_name)
    right_value = right.get(field_name)
    return isinstance(left_value, list) and left_value == right_value


def final_response(events: list[JsonObject]) -> str:
    for event in reversed(events):
        if event.get("type") != "assistant/message":
            continue
        data = event.get("data")
        if not isinstance(data, dict):
            continue
        message = data.get("message")
        content_owner = message if isinstance(message, dict) else data
        content = content_owner.get("content")
        if not isinstance(content, list):
            continue
        parts: list[str] = []
        for block in content:
            if isinstance(block, dict) and block.get("type") == "text":
                parts.append(str(block.get("text") or ""))
        return "".join(parts)
    return ""


def finish_reason(events: list[JsonObject]) -> str | None:
    """Return the last turn-ending kind.

    The input must contain root-session events from one owned run interval.

    Raises:
        SdkProtocolError: The last ``turn/end`` has no string reason kind.
    """
    for event in reversed(events):
        if event.get("type") != "turn/end":
            continue
        data = event.get("data")
        reason = data.get("reason") if isinstance(data, dict) else None
        kind = reason.get("kind") if isinstance(reason, dict) else None
        if not isinstance(kind, str):
            raise SdkProtocolError("turn/end event requires a string data.reason.kind")
        return kind
    return None

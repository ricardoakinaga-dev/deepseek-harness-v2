# Relatório de auditoria: DeepSeek Harness

English | [中文](auditoria-deepseek-harness-2026-08-24.zh.md)

Data da auditoria: 24/08/2026; escopo: documentação em `docs/`, arquitetura, código-fonte, testes, gates, build, segurança e artefatos publicados; método: inspeção somente leitura, execução dos gates disponíveis e comparação entre documentação, implementação e resultados observados.

## Resultado geral

Nota geral: **87/100**.

O projeto possui uma fundação técnica muito forte: arquitetura modular baseada em plugins, persistência orientada a eventos, contratos TypeScript rigorosos, documentação automatizada e boa cobertura de cenários reais.

Ainda não considero o repositório totalmente green para produção porque existem quatro pontos materiais: `pnpm run hygiene` falha em uma verificação de vendorização; a suíte completa de testes termina com falhas por timeout; os snapshots falham por timeout de subprocessos e avisos do Node.js; e o provedor HTTP declara explicitamente que não implementa proteção contra SSRF ou acesso à rede privada.

## Pontos fortes e fracos em resumo

Pontos fortes:

- A arquitetura de plugins, capacidades e consumers é coerente e extensível.
- O log de sessão torna o estado visível ao modelo reconstruível e auditável.
- Persistência SQLite, invariantes relacionais e replay formam uma base madura.
- TypeScript estrito, IDs opacos, unions discriminadas e gates estáticos reduzem erros de integração.
- A documentação possui automação abrangente: o `doc-sync` aprovou 28 de 28 gates.
- Os smokes de artefatos construídos aprovaram 30 de 30 testes.
- O tratamento de credenciais e as limitações do sandbox são documentados de forma honesta.

Pontos fracos:

- O branch principal não está completamente green porque `rescope-vendor` falha.
- A execução completa de testes é longa e sensível a contenção de recursos.
- A cobertura completa não terminou com sucesso nesta execução.
- O web fetch não bloqueia SSRF nem destinos de rede privada.
- Há warnings de listeners, chaves React, assertions assíncronas e chunks grandes.

## Notas por dimensão

As notas são julgamentos de auditoria, não percentuais de cobertura.

| Dimensão auditada | Nota | Avaliação |
|---|---:|---|
| Arquitetura geral e modularidade | 94 | Excelente separação por plugins, capacidades e consumers. |
| Extensibilidade e pontos de integração | 93 | Extension points bem definidos e documentados. |
| Documentação arquitetural | 94 | Clara, abrangente e alinhada ao desenho do sistema. |
| Navegação e usabilidade da documentação | 86 | Rica, porém extensa e com alguns catálogos muito grandes. |
| Automação e sincronização documental | 96 | `doc-sync`: 28 gates aprovados. |
| Processo de documentação bilíngue | 91 | Pareamento, hashes e estrutura são bem automatizados. |
| TypeScript e segurança de tipos | 94 | Typecheck, lint e contratos estáticos muito fortes. |
| Agent loop e ciclo de vida | 92 | Boa persistência de turnos, abortos, ferramentas e invariantes. |
| Persistência, replay e durabilidade | 95 | Um dos pontos mais fortes do projeto. |
| Testes unitários e integração | 83 | Grande amplitude, mas a suíte completa não termina limpa. |
| Snapshots de comportamento | 82 | Boa estratégia, porém com falhas de timeout e ambiente. |
| Cobertura de código | 78 | O gate completo não foi concluído com sucesso nesta execução. |
| Build e integridade dos artefatos | 89 | Build e smokes publicados passaram; existem warnings. |
| API, SDK e protocolo | 90 | Boa geração de contratos e validação de artefatos. |
| Sandbox, credenciais e isolamento | 84 | Controles fortes, mas com limitações explícitas. |
| Segurança de rede e web | 82 | Bons limites HTTP, mas falta defesa contra SSRF. |
| Interface e experiência visual | 86 | Boa cobertura, com warnings React e chunks grandes. |
| Performance e tempo de feedback | 68 | Principal fraqueza operacional. |
| Portabilidade entre plataformas | 87 | Linux, macOS e Windows considerados, com enforcement parcial no Windows. |
| Qualidade de release e higiene | 81 | Um gate de hygiene falhando no branch principal. |
| **Nota geral** | **87** | **Fundação excelente, ainda com pendências operacionais e de segurança.** |

## Auditoria da documentação

### Arquitetura e organização

A documentação de arquitetura explica o modelo mental central do projeto: tudo é plugin, as capacidades são compostas por definição, provider e consumer, e o loop possui pontos de extensão documentados. A estrutura está em [architecture.md](architecture.md).

O conteúdo respeita uma divisão razoável entre arquitetura, subsistemas, cookbooks, documentação de usuário, contratos de pacotes e referências geradas. Isso reduz a duplicação de regras e fornece um local claro para conceitos diferentes.

### Qualidade e automação

O documento [testing.md](testing.md) define camadas de testes unitários, integração, API real, snapshots, browser e smokes de artefatos. A política também diferencia corretamente o source plane do artifact plane.

O `doc-sync` aprovou 28 de 28 gates, incluindo links Markdown, catálogos gerados, Mermaid, eventos escopados, equivalência de tipos, JSDoc de exports, pareamento bilíngue, budgets e validação do website.

Esse é um ponto forte importante: a documentação é tratada como uma saída verificável do sistema, não apenas como texto mantido manualmente.

### Documentação bilíngue

O processo em [i18n/README.md](i18n/README.md) exige o trio `.md`, `.zh.md` e `.i18n.yaml`, com hashes dos blobs e verificação estrutural. Isso detecta alterações não confirmadas e evita que uma tradução fique silenciosamente desatualizada.

A limitação está corretamente registrada: o gate confirma hashes e estrutura, mas não consegue avaliar sozinho se as duas versões têm a mesma qualidade semântica ou terminologia natural.

### Usabilidade e oportunidades de melhoria

A documentação é abrangente, mas alguns catálogos e referências são muito extensos. Isso é justificável para referências geradas, porém aumenta o custo de leitura e de atualização.

Seria útil acrescentar uma entrada curta para novos contribuidores com o caminho mínimo para instalar, executar um exemplo, alterar um plugin e executar os gates relevantes. Também seria útil separar mais explicitamente o caminho de operação diária do caminho de arquitetura avançada.

## Auditoria do programa

### Arquitetura e extensibilidade

A separação por pacotes e capabilities é consistente. A extensão do sistema ocorre por providers e consumers, em vez de concentrar comportamento diretamente no agent loop. Isso facilita testar providers localmente e trocar implementações por plataforma.

Há boa simetria entre serviços de shell, filesystem, web, LLM, subagents, workflows, terminal, skills, sessão e interação.

### Agent loop e ciclo de vida

O loop registra limites duráveis de turnos e passos, reconstrói cabeçalhos de requisição, persiste chunks e mensagens, processa chamadas de ferramentas e trata abortos.

O scheduler de ferramentas possui pool limitado, barreiras, resultados ordenados, reclassificação e resultados sintéticos para operações puladas após abortos. As invariantes verificam que a requisição congelada, o ID da sessão, as mensagens derivadas do log e os cabeçalhos permanecem consistentes.

### Persistência e replay

O armazenamento SQLite usa schema versionado, `foreign_keys`, transações, identificador de aplicação, verificações de durabilidade, revisões, packing/compression e reparo de estado obsoleto.

A combinação entre eventos duráveis, validação de envelopes, reconstrução de mensagens e testes diferenciais é uma das partes mais maduras do sistema.

### Segurança

O armazenamento local de credenciais usa escrita atômica, locks e permissões restritivas. O sandbox adota falha fechada e descreve explicitamente suas limitações, incluindo o enforcement parcial em Windows.

O principal risco é o web fetch: o provider impõe limites de URL, resposta, timeout, charset, content type e redirects, mas não bloqueia destinos privados ou loopback. A documentação em `packages/web/web-fetch-http/src/provider.ts` alerta corretamente para essa limitação, porém o risco técnico continua existindo.

### Build e artefatos

`typecheck`, `lint` e `build` passaram. Os smokes de binários e workers compilados aprovaram 30 de 30 testes.

O build emite warnings de timing de plugins e o Vite informa chunks acima de 500 KB, incluindo um chunk de vendor próximo de 745 KB e um chunk de C++ próximo de 638 KB. Isso não bloqueia a execução, mas merece análise de carregamento inicial e code splitting.

### Testes e cobertura

`pnpm run test` aprovou 14.589 testes e falhou em quatro testes por timeout. Os testes que falharam passaram quando executados isoladamente com timeout maior e um worker, o que aponta para contenção de recursos e fragilidade do harness.

`pnpm run test:e2e` aprovou 131 testes; os cenários dependentes de API real foram ignorados porque não havia `DEEPSEEK_API_KEY`.

`pnpm run test:snapshot` aprovou 120 testes e falhou em seis. As falhas envolveram subprocessos que excederam 30 segundos e warnings do SQLite no stderr.

A cobertura particionada apresentou timeouts em testes de geração Typert, catálogo de cliente e Markdown incremental, e não foi possível concluir o gate completo. Não atribuo uma nota de cobertura numérica porque os dados de cobertura não foram concluídos de forma confiável.

## Achados prioritários

| ID | Severidade | Achado | Impacto | Ação recomendada |
|---|---|---|---|---|
| AUD-001 | Alta | `rescope-vendor` falha por edições exatas obsoletas. | Release e hygiene não ficam completamente verdes. | Atualizar ou remover as edições antigas e adicionar regressão para o estado final. |
| AUD-002 | Alta | Testes completos, snapshots e cobertura sofrem timeouts. | CI instável, feedback lento e falsos negativos. | Particionar por custo, limitar concorrência e separar startup de execution timeout. |
| AUD-003 | Alta condicional | Web fetch não possui proteção contra SSRF ou rede privada. | Um modelo pode alcançar serviços internos em ambientes expostos. | Implementar política de egress, allowlist e validação de IP/redirect. |
| AUD-004 | Média | Snapshots dependem de warning do Node e timeout de subprocesso. | Transcrições falham por condições do ambiente. | Fixar o ambiente dos fixtures e manter stderr estrito. |
| AUD-005 | Média | Feedback documental e de cobertura é muito lento. | Alto custo de desenvolvimento e diagnóstico. | Otimizar geração, cache, particionamento e uso de memória. |
| AUD-006 | Baixa/média | Warnings de chaves React, listeners e assertion não aguardada. | Reduzem a confiabilidade dos sinais de qualidade. | Corrigir os warnings antes de atualizar dependências principais. |

## Verificações executadas

| Verificação | Resultado |
|---|---|
| `pnpm install --frozen-lockfile` | Aprovado com Node 22.19 e pnpm 11.7. |
| `pnpm run doc-sync` | 28/28 gates aprovados. |
| `pnpm run typecheck` | Aprovado. |
| `pnpm run lint` | Aprovado. |
| `pnpm run build` | Aprovado. |
| `pnpm run hygiene` após build | 12/13 gates aprovados. |
| `pnpm run test` | 4 falhas por timeout. |
| `pnpm run test:e2e` | 131 aprovados; testes de API ignorados sem chave. |
| `pnpm run test:snapshot` | 6 falhas por timeout ou warning. |
| Smokes de artefatos compilados | 30/30 aprovados. |
| Cobertura particionada | Não concluída; shards apresentaram timeouts. |

## Limitações da auditoria

- Não havia `DEEPSEEK_API_KEY`, portanto o comportamento de provedores em API real não foi validado.
- Não foi executado o `check:windows-wine` nem uma matriz real de macOS e Windows.
- Não foi executado teste de carga de produção ou penetration test externo.
- A qualidade semântica das traduções existentes não foi revisada integralmente.
- A execução local utilizou Node 22.19 e pnpm 11.7 porque o Node padrão do host era incompatível com os engines declarados pelo projeto.

## Plano recomendado

1. Corrigir imediatamente o `rescope-vendor` para recuperar `hygiene` totalmente verde.
2. Estabilizar a suíte unitária, os snapshots e a cobertura sob execução completa.
3. Resolver ou isolar formalmente o risco de SSRF antes de expor o web fetch a ambientes não confiáveis.
4. Corrigir warnings de testes, listeners, chaves React e assertions não aguardadas.
5. Reduzir tempo e memória dos gates, principalmente Typert, documentação e cobertura.
6. Avaliar o carregamento inicial dos chunks Vite.
7. Criar uma introdução operacional curta para novos contribuidores.

## Conclusão

O DeepSeek Harness tem uma arquitetura de nível avançado, especialmente em composição por plugins, persistência, rastreabilidade, segurança de tipos e automação documental.

A principal diferença entre o estado atual e um produto pronto para uma release mais confiável não está na arquitetura central, mas na operação: os gates precisam terminar verdes, os testes precisam ser previsíveis sob carga real, a proteção de rede precisa ser reforçada e o tempo de feedback precisa ser reduzido.

Com esses pontos resolvidos, o projeto poderia evoluir de 87/100 para a faixa de 92–95/100.

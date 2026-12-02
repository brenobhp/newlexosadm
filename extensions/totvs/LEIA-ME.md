# ADM Lexos — extensão TOTVS v5.9.13

## Extensão

- Retomada prioriza clientes pendentes; depois falhas de rede/timeout e demais erros repetíveis; erros definitivos ficam por último. Uma ficha já baixada aguardando ACK continua protegida.
- Falha de transporte no download registra nome, mensagem, etapa, tentativa, duração em ms e, quando disponíveis, etapa de transporte e status HTTP. URLs e credenciais são removidas.
- Falha de rede/timeout não confirma erro na primeira tentativa: cliente volta ao fim da fila. Limite: três tentativas de download por cliente na mesma execução, incluindo a primeira, preservadas após reinício do worker.
- Cinco falhas de rede consecutivas geram pausa de download com intervalo de 30 segundos. Até três retomadas automáticas; depois exige intervenção manual. Alarmes do Chrome podem executar a retomada depois do horário previsto.
- Backoff de 5s/15s foi removido das falhas de transporte do download. Criação de sessão mantém comportamento anterior e tentativas limitadas.
- ACK usa contadores autoritativos do servidor. Reprocessar erro como erro não aumenta artificialmente o total de falhas.
- Atividade informa cliente, fase, posição da fila, ciclo e quantidade de falhas reprocessadas. Heartbeat é sinal de conexão, não avanço de cliente.
- Pausa manual nunca é retomada automaticamente. Pausas de sessão TOTVS/ADM também exigem verificação manual. Retomadas de cooldown mantêm o mesmo runId; plano explícito do ADM cria novo runId.

## Servidor / tela

Servidor atualizado fornece prioridade no plano de retomada, classificação e diagnósticos, ACK autoritativo, atividade e histórico de pausas. Pausas são deduplicadas por ID. Retomada automática só reabre a pausa específica de download, com o mesmo runId; não reabre pausa manual.

Extensão v5.9.12 continua compatível durante execução existente, mas não fornece atividade detalhada nem o novo reagendamento. Histórico antigo ausente não é reconstruído; motivo apagado por uma retomada antiga permanece desconhecido.

## Preservado da v5.9.12

Parser XLSX/OOXML e SpreadsheetML, campos financeiros e líquido = bruto × 0,9165 permanecem idênticos. Quando a ficha possui líquido, vale o valor da ficha. "Cliente não localizado" continua falha individual após revalidação; período sem ficha HTTP500/400 mantém uma única tentativa curta adicional. Fallback segue a opção escolhida no ADM.

## Atualização

**Recarregar/remover a extensão interrompe o worker local. Se existe importação em execução, escolha o momento da atualização; este pacote não cancela nem altera automaticamente o job no servidor.**

1. Extraia o ZIP em uma pasta permanente. Prefira atualizar os arquivos da mesma pasta já instalada para preservar estado local e ficha aguardando confirmação.
2. Abra `chrome://extensions`, habilite **Modo do desenvolvedor** e use **Recarregar**. Para nova instalação, use **Carregar sem compactação** e selecione a pasta com `manifest.json`.
3. Recarregue a aba do ADM Lexos para substituir a ponte antiga. Configure token ADM somente se ausente/expirado.
4. Faça login no Portal de Suporte TOTVS, no mesmo perfil do Chrome, e use **Verificar conexão**. Empodera é sessão separada.
5. Se precisar de retomada explícita, selecione o job no histórico e use **Retomar pendentes e falhos**. Não é necessário excluir registros já confirmados.

Chrome/computador desligados não executam coleta ou cooldown. Ao reabrir, a extensão reconcilia com o ledger; não repete clientes confirmados. Sessão instalada/configurada não equivale a sessão TOTVS validada. Tokens Empodera permanecem na própria página; permissões e regras financeiras do ADM não mudaram.

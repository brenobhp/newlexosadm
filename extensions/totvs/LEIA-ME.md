# ADM Lexos — extensão TOTVS v5.9.12

## O que mudou na v5.9.12

- O portal TOTVS passou a entregar a ficha de faturamento em XLSX (antes era XML). A v5.9.10 rejeitava esse arquivo com "TOTVS retornou arquivo vazio ou inválido". Agora os dois formatos são lidos.
- "Cliente não localizado" (HTTP 500 na criação da sessão do cliente) volta a ser falha só daquele cliente; a importação segue para o próximo em vez de pausar.
- Cliente sem ficha no período: uma nova tentativa curta, sem esperar 20 segundos.
- A ficha nova do portal não traz mais a coluna de valor líquido. A extensão calcula: Líquido = Bruto × 0,9165 (PIS 0,65% + COFINS 3% + INSS 2,70% + ISS 2%). Se a ficha trouxer valor líquido, vale o da ficha.
- Somente `background.js` mudou de comportamento; os demais arquivos só tiveram o número da versão atualizado.

## Atualização

1. Extraia este ZIP em uma pasta permanente.
2. Abra `chrome://extensions` e habilite **Modo do desenvolvedor**.
3. Na extensão ADM Lexos, use **Recarregar** se a pasta instalada foi atualizada. Caso contrário, remova a versão antiga e use **Carregar sem compactação**, selecionando a pasta com `manifest.json`.
4. Recarregue a aba do ADM Lexos (F5) para trocar a ponte antiga pela v5.9.12.
5. Clique em **Verificar conexão**. Configure o token ADM apenas se a tela indicar que está ausente ou expirado.

Para conservar o progresso local e uma ficha já baixada aguardando confirmação, prefira atualizar os arquivos da mesma pasta e **Recarregar** a extensão, em vez de removê-la. Confirmados no servidor permanecem seguros em ambos os casos.

## Fichas de faturamento

Faça login em `https://suporte.totvs.com/portal/p/10098/autoatendimento-interno` no mesmo perfil do Chrome. A sessão do Empodera é separada e não é exigida para fichas de faturamento.

Extensão instalada e token configurado não significam login TOTVS. A versão nova só habilita a coleta após validar a sessão do portal. Cookies de analytics e páginas de login não contam como conexão.

## Importação que ficou presa

Após atualizar e recarregar o ADM, selecione a importação no histórico. Use **Parar** para interromper a tentativa, inclusive durante conexão/criação. A parada manual não é retomada automaticamente por alarmes ou reinício do Chrome.

Depois de entrar no portal, use **Verificar conexão** e **Retomar pendentes/falhos**. Clientes confirmados não são repetidos; falhas continuam visíveis no histórico. Não é necessário excluir importações ou fichas.

Retentativas de rede têm limite. Sessão expirada/indisponível pausa a coleta, em vez de registrar milhares de clientes com a mesma falha. Desligar o computador interrompe a execução; a extensão não executa enquanto Chrome/computador estão desligados.

## Segurança e compatibilidade

O token Empodera permanece na própria página, sem ser transmitido ao ADM ou persistido no worker. Regras financeiras, registros importados, competências e permissões do ADM não são alterados por esta atualização.

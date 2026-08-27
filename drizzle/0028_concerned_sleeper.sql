ALTER TABLE `contratos` DROP INDEX `uq_contrato_v2`;--> statement-breakpoint
ALTER TABLE `contratos` ADD `data_cancelamento` date;--> statement-breakpoint
UPDATE `contratos` SET `numero_contrato` = '' WHERE `numero_contrato` IS NULL;--> statement-breakpoint
UPDATE `contratos` SET `codigo_produto` = '' WHERE `codigo_produto` IS NULL;--> statement-breakpoint
UPDATE `contratos` SET `item` = '' WHERE `item` IS NULL;--> statement-breakpoint
ALTER TABLE `contratos` MODIFY COLUMN `numero_contrato` varchar(100) NOT NULL DEFAULT '';--> statement-breakpoint
ALTER TABLE `contratos` MODIFY COLUMN `codigo_produto` varchar(100) NOT NULL DEFAULT '';--> statement-breakpoint
ALTER TABLE `contratos` MODIFY COLUMN `item` varchar(100) NOT NULL DEFAULT '';--> statement-breakpoint
UPDATE `contratos` keep_row
JOIN (
  SELECT grouped.* FROM (
    SELECT
      `codigo_t`, `codigo_produto`, `numero_contrato`, `item`,
      CAST(SUBSTRING_INDEX(GROUP_CONCAT(`id` ORDER BY (`data_assinatura_item` IS NOT NULL AND `data_assinatura_item` <> '1900-01-01') DESC, `updated_at` DESC, `id` DESC), ',', 1) AS UNSIGNED) AS `keep_id`,
      CAST(SUBSTRING_INDEX(GROUP_CONCAT(`id` ORDER BY `updated_at` DESC, `id` DESC), ',', 1) AS UNSIGNED) AS `latest_id`
    FROM `contratos`
    GROUP BY `codigo_t`, `codigo_produto`, `numero_contrato`, `item`
  ) grouped
) dedup ON dedup.`keep_id` = keep_row.`id`
JOIN `contratos` latest_row ON latest_row.`id` = dedup.`latest_id`
SET
  keep_row.`codigo_agrupador` = COALESCE(NULLIF(latest_row.`codigo_agrupador`, ''), keep_row.`codigo_agrupador`),
  keep_row.`agrupador` = COALESCE(NULLIF(latest_row.`agrupador`, ''), keep_row.`agrupador`),
  keep_row.`centro_custo` = COALESCE(NULLIF(latest_row.`centro_custo`, ''), keep_row.`centro_custo`),
  keep_row.`descricao_produto` = COALESCE(NULLIF(latest_row.`descricao_produto`, ''), keep_row.`descricao_produto`),
  keep_row.`descricao_grupo_produto` = COALESCE(NULLIF(latest_row.`descricao_grupo_produto`, ''), keep_row.`descricao_grupo_produto`),
  keep_row.`numero_proposta` = COALESCE(NULLIF(latest_row.`numero_proposta`, ''), keep_row.`numero_proposta`),
  keep_row.`quantidade_item` = COALESCE(latest_row.`quantidade_item`, keep_row.`quantidade_item`),
  keep_row.`valor_unitario` = COALESCE(latest_row.`valor_unitario`, keep_row.`valor_unitario`),
  keep_row.`valor_total_bruto` = COALESCE(latest_row.`valor_total_bruto`, keep_row.`valor_total_bruto`),
  keep_row.`valor_total_contrato` = COALESCE(latest_row.`valor_total_contrato`, keep_row.`valor_total_contrato`),
  keep_row.`status_contrato` = COALESCE(NULLIF(latest_row.`status_contrato`, ''), keep_row.`status_contrato`),
  keep_row.`data_situacao` = COALESCE(latest_row.`data_situacao`, keep_row.`data_situacao`),
  keep_row.`updated_at` = GREATEST(keep_row.`updated_at`, latest_row.`updated_at`);--> statement-breakpoint
DELETE duplicate_row
FROM `contratos` duplicate_row
JOIN (
  SELECT grouped.* FROM (
    SELECT
      `codigo_t`, `codigo_produto`, `numero_contrato`, `item`,
      CAST(SUBSTRING_INDEX(GROUP_CONCAT(`id` ORDER BY (`data_assinatura_item` IS NOT NULL AND `data_assinatura_item` <> '1900-01-01') DESC, `updated_at` DESC, `id` DESC), ',', 1) AS UNSIGNED) AS `keep_id`
    FROM `contratos`
    GROUP BY `codigo_t`, `codigo_produto`, `numero_contrato`, `item`
  ) grouped
) dedup
  ON dedup.`codigo_t` = duplicate_row.`codigo_t`
  AND dedup.`codigo_produto` = duplicate_row.`codigo_produto`
  AND dedup.`numero_contrato` = duplicate_row.`numero_contrato`
  AND dedup.`item` = duplicate_row.`item`
WHERE duplicate_row.`id` <> dedup.`keep_id`;--> statement-breakpoint
ALTER TABLE `contratos` DROP INDEX `uq_contrato_v2`;--> statement-breakpoint
ALTER TABLE `contratos` ADD CONSTRAINT `uq_contrato_v3` UNIQUE(`codigo_t`,`codigo_produto`,`numero_contrato`,`item`);

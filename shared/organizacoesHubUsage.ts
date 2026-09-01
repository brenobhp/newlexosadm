export type OrganizacaoHubUsage = {
  ultimo_gmv?: number | string | null;
  faturamento_hub?: number | string | null;
  receita_hub?: number | string | null;
  tem_contrato_hub_principal?: number | string | null;
  ultima_atividade?: string | Date | null;
};

export function getOrganizacaoHubUsageReasons(
  organizacao: OrganizacaoHubUsage,
  maxUltimaAtividade: Date | null,
) {
  const reasons: string[] = [];
  if (Number(organizacao.ultimo_gmv || 0) > 0) reasons.push("gmv");
  if (Number(organizacao.faturamento_hub || 0) > 0) reasons.push("faturamento");
  if (Number(organizacao.receita_hub || 0) > 0) reasons.push("receita");
  if (Number(organizacao.tem_contrato_hub_principal || 0) === 1) reasons.push("contrato");

  if (organizacao.ultima_atividade && maxUltimaAtividade) {
    const activity = new Date(organizacao.ultima_atividade);
    const threshold = new Date(maxUltimaAtividade.getTime() - 30 * 24 * 60 * 60 * 1000);
    if (!Number.isNaN(activity.getTime()) && activity >= threshold) reasons.push("atividade");
  }
  return reasons;
}

export function isOrganizacaoEmUsoHub(
  organizacao: OrganizacaoHubUsage,
  maxUltimaAtividade: Date | null,
) {
  return getOrganizacaoHubUsageReasons(organizacao, maxUltimaAtividade).length > 0;
}

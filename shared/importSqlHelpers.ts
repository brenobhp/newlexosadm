export const ERP_INTEGRACOES_SQL = `select Integracao.TenantId, plataforma.Nome
from Integracao
inner join plataforma on Integracao.PlataformaId = plataforma.PlataformaId
where iserp = 'true'
  and habilitado = 'true'
  and deleted = 'false'`;

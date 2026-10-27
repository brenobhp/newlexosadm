function clean(code: string): string { return code ? code.replace(/\.0+$/, "") : code; }

/** Same field mapping and natural upsert key as the existing billing import. */
export function mapBillingRecords(userId: number, jobId: string, clientCode: string, records: Record<string, any>[], dateFrom: string, dateTo: string) {
  const trunc = (val: any, maxLen: number): string | null => {
    if (val == null || val === "") return null;
    const s = String(val).trim();
    return s.length > maxLen ? s.substring(0, maxLen) : s;
  };
  const parseDate = (val: any): any => {
    if (val == null || val === "") return null;
    const s = String(val).trim();
    if (s.includes("T")) return s.split("T")[0];
    const parts = s.match(/(\d{2})\/(\d{2})\/(\d{4})/);
    if (parts) return `${parts[3]}-${parts[2]}-${parts[1]}`;
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
    return null;
  };
  return records.map(r => ({
    userId, jobId,
    clienteFatu: trunc(clean(r.CLIEN_FATU || r.clienteFatu || r.cliente_fatu || clientCode), 50) || clientCode,
    nomeClien: trunc(r.NOME_CLIEN || r.nomeClien || r.nome_clien, 500),
    contrato: trunc(r.CONTRATO || r.contrato, 50) || "",
    proposta: trunc(r.PROPOSTA || r.proposta, 50) || "",
    condPagto: trunc(r.COND_PAGTO || r.condPagto || r.cond_pagto, 50),
    produto: trunc(r.PRODUTO || r.produto, 100) || "",
    descpro: trunc(r.DESCPRO || r.descpro, 500),
    quant: trunc(r.QUANT || r.quant, 30), un: trunc(r.UN || r.un, 10),
    valUnit: trunc(r.VAL_UNIT || r.valUnit || r.val_unit, 30),
    valTotal: trunc(r.VAL_TOTAL || r.valTotal || r.val_total, 30),
    perRateio: trunc(r.PER_RATEIO || r.perRateio || r.per_rateio, 30),
    qtdRateio: trunc(r.QTD_RATEIO || r.qtdRateio || r.qtd_rateio, 30),
    compet: trunc(r.COMPET || r.compet, 20) || "", rps: trunc(r.RPS || r.rps, 30),
    nfEletr: trunc(r.NF_ELETR || r.nfEletr || r.nf_eletr, 30) || "",
    emissao: parseDate(r.EMISSAO || r.emissao), vencto: parseDate(r.VENCTO || r.vencto),
    parcela: trunc(r.PARCELA || r.parcela, 30) || "",
    valLiqd: trunc(r.VAL_LIQD || r.valLiqd || r.val_liqd, 30),
    mennota: trunc(r.MENNOTA || r.mennota, 30), dateFrom, dateTo,
    source: (r.SOURCE || r.source || "ficha") as string,
  }));
}

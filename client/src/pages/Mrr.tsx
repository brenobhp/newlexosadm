import { useState } from "react";
import { MrrActivityMatrix } from "@/components/MrrActivityMatrix";

type MrrTab = "hub" | "erp";

export default function MrrPage() {
  const [activeTab, setActiveTab] = useState<MrrTab>(() => new URLSearchParams(window.location.search).get("tab") === "erp" ? "erp" : "hub");
  const selectTab = (tab: MrrTab) => {
    setActiveTab(tab);
    const url = new URL(window.location.href);
    if (tab === "hub") url.searchParams.delete("tab"); else url.searchParams.set("tab", tab);
    window.history.replaceState({}, "", url);
  };

  return (
    <div className="space-y-6">
      <div><h1 className="text-2xl font-semibold tracking-tight">MRR</h1><p className="mt-1 text-sm text-muted-foreground">Receita recorrente mensal por organização HUB e cliente ERP</p></div>
      <div className="flex gap-1 overflow-x-auto border-b">
        {(["hub", "erp"] as const).map((tab) => <button key={tab} onClick={() => selectTab(tab)} className={`whitespace-nowrap border-b-2 px-4 py-2 text-sm font-medium transition-colors ${activeTab === tab ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-foreground"}`}>{tab === "hub" ? "Organizações HUB" : "Clientes ERP"}</button>)}
      </div>
      {activeTab === "hub" ? <MrrActivityMatrix segment="HUB" /> : <MrrActivityMatrix segment="ERP" />}
    </div>
  );
}

import type { CSSProperties } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getInventoryPrintData } from "@/lib/dal/inventory";
import { foregroundFor } from "@/lib/domain/site-theme";
import { inventoryPrintDictionary } from "@/dictionaries/inventory-print";
import { inventoryPrintName } from "@/lib/domain/inventory-print";
import { PrintButton } from "@/app/sites/[host]/[lang]/guia/[token]/print-button";
import styles from "./inventory-print.module.css";

export const metadata: Metadata = { robots: { index: false, follow: false, noarchive: true } };

export default async function InventoryPrintPage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const data = await getInventoryPrintData(await searchParams);
  if (!data) notFound();
  const brandStyle: CSSProperties & Record<`--${string}`, string> = {
    "--inventory-primary": data.theme.primary,
    "--inventory-accent": data.theme.accent,
    "--inventory-foreground": foregroundFor(data.theme.primary),
  };
  return <article className={styles.inventory} style={brandStyle} lang={data.lang === "both" ? "es" : data.lang}>
    <div className={styles.controls}><PrintButton autoPrint label={inventoryPrintName(inventoryPrintDictionary.es.print, inventoryPrintDictionary.en.print, data.lang)} /></div>
    {data.pages.map((page, index) => <section className={styles.sheet} key={index}>
      <header className={styles.header}>
        {/* Native image lets the shared print button await the original logo's decode. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {data.logoUrl && <img src={data.logoUrl} alt="" className={styles.logo} />}
        <div><p>{data.propertyName}</p><h1>{page.sheet.title}</h1></div>
      </header>
      {data.unitName && <p className={styles.unit}>{data.unitName}</p>}
      <h2>{page.name}</h2>
      {page.sheet.emptyMessage ? <p>{page.sheet.emptyMessage}</p> : <table>
        <thead><tr><th scope="col">{page.sheet.itemLabel}</th><th scope="col">{page.sheet.quantityLabel}</th></tr></thead>
        <tbody>{page.sheet.rows.map((row, rowIndex) => <tr key={rowIndex}><td>{row.name}</td><td>{row.quantity}</td></tr>)}</tbody>
      </table>}
    </section>)}
  </article>;
}

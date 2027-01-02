import { NumericalFigureDetails, NumericalReceipt } from "../../components/NumericalReceipt";
import type { BodyAnswerFigure } from "../../surface/body-viewpoint";
import type { DocumentPreview, EvidenceLink } from "../../surface/types";

export function EvidenceSheet({
  link, figure, page, preview, left, top, onClose, onPage, receipt,
}: {
  link: EvidenceLink;
  figure: string;
  page: number;
  preview: DocumentPreview | null;
  left: number;
  top: number;
  onClose: () => void;
  onPage: (page: number) => void;
  receipt?: BodyAnswerFigure | null;
}) {
  const pageCount = preview?.status === "ready" ? preview.pageCount : page;
  const heading = link.label.trim() || "Source statement";
  return <aside className="body-evidence-sheet" style={{ left: `${left}px`, top: `${top}px` }} aria-label="Attesting statement">
    <div className="body-evidence-sheet-top">
      <p className="body-evidence-sheet-name">{heading}</p>
      <button type="button" className="text-button" onClick={onClose}>Close</button>
    </div>
    <p className="body-evidence-sheet-page">Page {page}{pageCount > 1 ? ` of ${pageCount}` : ""}</p>
    {figure.trim() ? <p className="body-evidence-sheet-figure">{figure}</p> : null}
    <button type="button" className="text-button" onClick={() => onPage(page)}>Open {heading}</button>
    {preview?.status === "ready" && preview.image ? <img className="body-evidence-sheet-page-image" src={preview.image} alt={`${heading} page ${page}`} /> : null}
    {preview?.status === "ready" && preview.text ? <p className="body-evidence-sheet-text">{preview.text}</p> : null}
    {preview?.status === "unavailable" ? <p className="body-evidence-sheet-text">Preview unavailable. Original saved on this computer.</p> : null}
    {!preview ? <p className="body-evidence-sheet-text">Reading the attesting statement…</p> : null}
    {receipt?.numerical ? <NumericalFigureDetails figure={receipt.numerical} /> : null}
    {receipt?.receipts?.map((item) => <NumericalReceipt key={item.id} receipt={item} question={receipt.question} />)}
    {pageCount > 1 ? <div className="body-evidence-sheet-pager">
      <button type="button" className="text-button" aria-disabled={page <= 1} onClick={() => { if (page > 1) onPage(page - 1); }}>Previous page</button>
      <button type="button" className="text-button" aria-disabled={page >= pageCount} onClick={() => { if (page < pageCount) onPage(page + 1); }}>Next page</button>
    </div> : null}
  </aside>;
}

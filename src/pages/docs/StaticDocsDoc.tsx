/**
 * Server-rendered copy of a docs page so search engines and first paint get
 * the full text, a unique title/description (route head) and one <h1> (the
 * markdown heading). Same layout classes as DocsPage, plain links only —
 * the full app takes over once it has loaded.
 */
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { DOCS, docPath, type DocEntry } from "./catalogue";
import "@/styles/ceyo.css";

export function StaticDocsDoc({ doc }: { doc: DocEntry | undefined }) {
  return (
    <div className="agent-hub ceyo-page ceyo-docs" data-no-translate>
      <header className="ceyo-top">
        <a className="gx-round" aria-label="Ceyo home" href="/">‹</a>
        <span>Docs</span>
        <span className="ceyo-top-action" />
      </header>
      <nav aria-label="Docs topics">
        {DOCS.map((d) => (
          <a key={d.slug} href={docPath(d.slug)} aria-current={doc && d.slug === doc.slug ? "page" : undefined}>
            {d.label}
          </a>
        ))}
      </nav>
      <div className="ceyo-scroll">
        {doc ? (
          <main className="cx-md">
            <Markdown remarkPlugins={[remarkGfm]}>{doc.source}</Markdown>
          </main>
        ) : (
          <main className="cx-md">
            <h1>Page not found</h1>
            <p>That docs page does not exist. Start with the <a href="/docs">docs overview</a>.</p>
          </main>
        )}
      </div>
    </div>
  );
}

export default StaticDocsDoc;

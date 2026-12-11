import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Check, ChevronLeft, ChevronRight, ChevronsUpDown, Search } from "lucide-react";
import { toast } from "sonner";
import { integrations as CATALOG, type Integration } from "@/lib/integrationsData";
import { disconnectIntegration, loadIntegrationConnections, loadIntegrationPermissions, loadToolkitCatalog, resolvePermissions, setIntegrationPermission, startIntegrationConnection, startOAuthAppConnection, waitForConnectionRefresh, integrationSlug, type AppPermissions, type IntegrationAccount, type IntegrationPermissions, type NeedsOAuthApp, type PermissionMode } from "@/lib/integrationBackend";
import { IntegrationLogo } from "@/components/chat/integrations/IntegrationRow";
import { getAuthState, subscribeAuthState } from "@/lib/authStore";
import { backToPrevious } from "@/hooks/useSmartBack";
import "@/styles/connectors.css";

type Nav = (to: string) => void;
let appsCache: { ownerId: string | null; updatedAt: number; connected: Record<string, boolean>; accounts: IntegrationAccount[] } | null = null;

/** Directory sections (Connectors home). Catalog categories map into four
 * clean sections; anything unmapped lands in Business so nothing is lost. */
const SECTIONS: { name: string; categories: string[] }[] = [
  { name: "Productivity", categories: ["Productivity", "Storage", "Scheduling", "Communication", "Notifications", "Design", "Apps"] },
  { name: "Social", categories: ["Social"] },
  { name: "Health", categories: ["Health", "Fitness", "Wellness"] },
  { name: "Business", categories: ["Business", "Marketing", "Payments", "Analytics", "Support", "Development", "Deployment", "Automation", "Finance", "CRM", "Sales"] },
];
const sectionOf = (item: Integration) =>
  SECTIONS.find((s) => s.categories.some((c) => c.toLowerCase() === item.category.toLowerCase()))?.name || "Business";
const FEATURED_SLUGS = ["gmail", "googlecalendar", "notion", "slack", "github", "googledrive"];

function Apps({ nav, appId, sub }: { nav: Nav; appId?: string; sub?: string }) {
  const ownerId = getAuthState().userId;
  if (appsCache?.ownerId !== ownerId) appsCache = null;
  const [connected, setConnectedState] = useState<Record<string, boolean>>(appsCache?.connected || {});
  const [accounts, setAccountsState] = useState<IntegrationAccount[]>(appsCache?.accounts || []);
  const setConnected = (v: Record<string, boolean>) => { appsCache = { ownerId, updatedAt: Date.now(), connected: v, accounts: appsCache?.accounts || [] }; setConnectedState(v); };
  const setAccounts = (v: IntegrationAccount[]) => { appsCache = { ownerId, updatedAt: Date.now(), connected: appsCache?.connected || {}, accounts: v }; setAccountsState(v); };
  const [error, setError] = useState("");
  const [tab, setTab] = useState<"available" | "connected">("available");
  const [expanded, setExpanded] = useState<string>("");
  const [busy, setBusy] = useState("");
  const [query, setQuery] = useState("");
  const [visibleCount, setVisibleCount] = useState(30);
  const [oauthNeeds, setOauthNeeds] = useState<NeedsOAuthApp | null>(null);
  const [clientId, setClientId] = useState("");
  const [clientSecret, setClientSecret] = useState("");
  const [perms, setPerms] = useState<IntegrationPermissions>({});
  const [autoApprove, setAutoApprove] = useState<string[]>([]);
  const [menuFor, setMenuFor] = useState("");
  const moreRef = useRef<HTMLDivElement>(null);
  const [catalog, setCatalog] = useState<Integration[]>(CATALOG);
  const catalogRef = useRef(catalog);
  catalogRef.current = catalog;
  useEffect(() => {
    let live = true;
    loadToolkitCatalog(CATALOG).then((items) => { if (live && items.length) { setCatalog(items); void refresh(); } }).catch(() => { /* keep static catalogue */ });
    loadIntegrationPermissions().then((r) => { if (live) { setPerms(r.permissions as IntegrationPermissions); setAutoApprove(r.autoApproveApps); } }).catch(() => { /* defaults apply */ });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const refresh = async (): Promise<boolean> => {
    try { const state = await loadIntegrationConnections(catalogRef.current); setConnected(state.connectedApps); setAccounts(state.accounts); setError(state.providerWarning || ""); return !state.providerWarning; } catch (e) { setError(e instanceof Error ? e.message : "Could not load accounts"); return false; }
  };
  useEffect(() => {
    if (!appsCache || Date.now() - appsCache.updatedAt > 30_000) void refresh();
    const unsubscribe = subscribeAuthState((state) => { if (state.userId !== ownerId) appsCache = null; });
    return () => { unsubscribe(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ownerId]);

  const finishConnect = async (item: Integration, popup: Window | null, before: number) => {
    if (popup) await waitForConnectionRefresh(async () => {
      const state = await loadIntegrationConnections(catalogRef.current);
      setConnected(state.connectedApps); setAccounts(state.accounts);
      return state.accounts.filter((a) => a.app === integrationSlug(item.app) && a.status === "ACTIVE").length > before;
    }, popup);
    toast.success(`${item.name} connected`);
    await refresh();
  };
  const toggle = async (item: Integration) => {
    setBusy(item.app);
    try {
      const before = accounts.filter((a) => a.app === integrationSlug(item.app) && a.status === "ACTIVE").length;
      const result = await startIntegrationConnection(item);
      if (result.mode === "needs_oauth_app") { setOauthNeeds(result.needsOAuthApp); return; }
      await finishConnect(item, result.popup, before);
    } catch (error) { toast.error(error instanceof Error ? error.message : "Could not connect"); } finally { setBusy(""); }
  };
  const submitOAuthApp = async (item: Integration) => {
    if (!clientId.trim() || !clientSecret.trim()) { toast.error("Enter both the Client ID and Client Secret"); return; }
    setBusy(item.app);
    try {
      const before = accounts.filter((a) => a.app === integrationSlug(item.app) && a.status === "ACTIVE").length;
      const result = await startOAuthAppConnection(item, clientId.trim(), clientSecret.trim());
      setClientSecret(""); setOauthNeeds(null);
      await finishConnect(item, result.popup, before);
    } catch (error) { toast.error(error instanceof Error ? error.message : "Could not connect"); } finally { setBusy(""); }
  };
  const disconnect = (item: Integration, account: IntegrationAccount) => {
    setMenuFor(""); setBusy(item.app);
    void disconnectIntegration(item, account.id).then(refresh).catch((e) => toast.error(e.message)).finally(() => setBusy(""));
  };
  const changePermission = async (item: Integration, kind: keyof AppPermissions, mode: PermissionMode) => {
    const slug = integrationSlug(item.app);
    setPerms((prev) => ({ ...prev, [slug]: { ...(prev[slug] || {}), [kind]: mode } }));
    try { await setIntegrationPermission(item.app, kind, mode); }
    catch (e) { toast.error(e instanceof Error ? e.message : "Could not save permission"); }
  };

  const initialsOf = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase();
  const Logo = ({ item, size, large }: { item: Integration; size: number; large?: boolean }) => (
    <span className={large ? "cn-logo cn-logo-lg" : "cn-logo"}>
      <span aria-hidden="true" style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", color: "#1c1c1e", fontWeight: 700, fontSize: Math.round(size * 0.36) }}>{initialsOf(item.name)}</span>
      <IntegrationLogo item={item} size={size} />
    </span>
  );
  const detail = appId ? catalog.find((item) => item.app === appId) : undefined;
  const detailAccounts = detail ? accounts.filter((a) => a.app === integrationSlug(detail.app)) : [];
  const isConnected = (item: Integration) => !!connected[item.app];
  const linkLabel = (item: Integration) => item.available === false ? "Unavailable" : isConnected(item) ? "View" : "Connect";

  const head = (title: string, back: () => void) => (
    <div className="cn-head">
      <button type="button" className="cn-round" aria-label="Back" onClick={back}><ChevronLeft size={22} /></button>
      <h1>{title}</h1><span style={{ width: 40 }} />
    </div>
  );

  // ── Permissions page ──────────────────────────────────────────────────
  if (detail && sub === "permissions") {
    const slug = integrationSlug(detail.app);
    const p = resolvePermissions(perms, slug, autoApprove);
    const hasAccount = detailAccounts.some((a) => a.status === "ACTIVE");
    const selector = (kind: keyof AppPermissions, label: string) => (
      <span className="cn-select">
        <select aria-label={label} value={p[kind]} onChange={(e) => void changePermission(detail, kind, e.target.value as PermissionMode)}>
          <option value="allow">Allow</option><option value="ask">Ask</option>
        </select><ChevronsUpDown size={15} />
      </span>
    );
    const permRow = (title: string, subText: string, control: React.ReactNode, dim = false) => (
      <div className={dim ? "cn-perm-row cn-dim" : "cn-perm-row"} key={title}>
        <div className="cn-perm-copy"><strong>{title}</strong>{subText && <small>{subText}</small>}</div>{control}
      </div>
    );
    const addBtn = <button type="button" className="cn-link" style={{ border: 0, background: "transparent", cursor: "pointer" }} onClick={() => void toggle(detail)}>Add</button>;
    return <div className="cn-page">
      {head(detail.name, () => nav(`/settings/apps/${encodeURIComponent(detail.app)}`))}
      <div className="cn-scroll">
        {error && <p className="cn-note" role="alert">{error}</p>}
        <p className="cn-label">Read permissions</p>
        <section className="cn-card" aria-label="Read permissions">
          {permRow(`Access ${detail.name} data`, "", hasAccount ? selector("read", "Access data") : addBtn, !hasAccount)}
          {permRow("Search and list", hasAccount ? "" : "Needs additional access", hasAccount ? selector("read", "Search and list") : addBtn, !hasAccount)}
        </section>
        <p className="cn-label">Write and delete permissions</p>
        <section className="cn-card" aria-label="Write and delete permissions">
          {permRow("Create and edit", hasAccount ? "" : "Needs additional access", hasAccount ? selector("write", "Create and edit") : addBtn, !hasAccount)}
          {permRow("Send on your behalf", "", hasAccount ? selector("write", "Send on your behalf") : addBtn, !hasAccount)}
          {permRow("Delete and move to trash", "Needs additional access", addBtn, true)}
        </section>
        <p className="cn-label">Background actions</p>
        <section className="cn-card" aria-label="Background actions">
          {permRow("Background sync", "", selector("background", "Background sync"))}
        </section>
        {hasAccount && <div className="cn-disconnect">
          <button type="button" disabled={!!busy} onClick={() => detailAccounts.filter((a) => a.status === "ACTIVE").forEach((a) => disconnect(detail, a))}>Disconnect</button>
        </div>}
      </div>
    </div>;
  }

  // ── App detail page ───────────────────────────────────────────────────
  if (detail) {
    const needsOAuthForm = detail.available !== false && (detail.authType === "oauth_app" || oauthNeeds?.slug === integrationSlug(detail.app));
    return <div className="cn-page">
      {head("", () => backToPrevious(() => nav("/settings/apps")))}
      <div className="cn-scroll">
        <div className="cn-detail-hero">
          <Logo item={detail} size={52} large /><h2>{detail.name}</h2><p>{detail.description}</p>
        </div>
        {error && <p className="cn-note" role="alert">{error}</p>}
        <p className="cn-label">Accounts</p>
        <section className="cn-card" aria-label="Accounts">
          {detailAccounts.map((account) => (
            <div className="cn-perm-row" key={account.id}>
              <span className="cn-avatar" aria-hidden="true">{(account.label || detail.name).trim()[0]?.toUpperCase() || "?"}</span>
              <div className="cn-perm-copy"><strong dir="auto">{account.label || detail.name}</strong>
                <small>{account.status === "ACTIVE" ? "Connected" : account.status}</small></div>
              {menuFor === account.id
                ? <button type="button" className="cn-link" style={{ border: 0, background: "transparent", cursor: "pointer", color: "#e0655f" }} aria-label={`Disconnect ${account.label || detail.name}`} disabled={!!busy} onClick={() => disconnect(detail, account)}>Disconnect</button>
                : <button type="button" className="cn-dots" aria-label={`Account options ${account.label || detail.name}`} onClick={() => setMenuFor(account.id)}>•••</button>}
            </div>
          ))}
          {detail.available !== false && (
            <button type="button" className="cn-row" disabled={busy === detail.app} onClick={() => needsOAuthForm ? undefined : void toggle(detail)}>
              <span className="cn-row-copy"><strong className="cn-add">{busy === detail.app ? "…" : "Add new account"}</strong></span>
            </button>
          )}
        </section>
        <section className="cn-card" style={{ marginTop: 18 }} aria-label="Permissions">
          <button type="button" className="cn-row" onClick={() => nav(`/settings/apps/${encodeURIComponent(detail.app)}/permissions`)}>
            <span className="cn-row-copy"><strong>Manage permissions</strong></span><ChevronRight size={18} />
          </button>
        </section>
        {detail.available === false && <p className="cn-note">This app can't be connected yet.</p>}
        {detail.available !== false && detail.authType === "own_credentials" && <p className="cn-note">You'll enter your own API key on the secure connect page.</p>}
        {needsOAuthForm && <>
          <p className="cn-note">{detail.name} connects through your own developer app. Create an app in {detail.name}'s developer settings, then paste its Client ID and Client Secret here. They are sent only to the connection service and never stored by Ceyo.{(oauthNeeds?.docsUrl || detail.docsUrl) && <> <a href={oauthNeeds?.docsUrl || detail.docsUrl} target="_blank" rel="noreferrer">How to create the app</a></>}</p>
          <div className="cn-oauth">
            <input aria-label="Client ID" placeholder="Client ID" autoComplete="off" value={clientId} onChange={(e) => setClientId(e.target.value)} />
            <input aria-label="Client Secret" placeholder="Client Secret" type="password" autoComplete="off" value={clientSecret} onChange={(e) => setClientSecret(e.target.value)} />
          </div>
          <button type="button" className="cn-connect-big" disabled={busy === detail.app} onClick={() => void submitOAuthApp(detail)}>{busy === detail.app ? "…" : detailAccounts.length ? "Add account" : "Connect"}</button>
        </>}
      </div>
    </div>;
  }

  // ── Connectors home ───────────────────────────────────────────────────
  const q = query.trim().toLowerCase();
  const matches = (item: Integration) => !q || `${item.name} ${item.description} ${item.app} ${item.category}`.toLowerCase().includes(q);
  const pool = catalog.filter(matches).filter((item) => tab === "available" || isConnected(item));
  const featured = FEATURED_SLUGS.map((slug) => catalog.find((i) => integrationSlug(i.app) === slug)).filter((i): i is Integration => !!i && matches(i)).slice(0, 3);
  const row = (item: Integration, withDesc = false) => (
    <button type="button" key={item.id} className="cn-row" onClick={() => nav(`/settings/apps/${encodeURIComponent(item.app)}`)}>
      <Logo item={item} size={26} />
      <span className="cn-row-copy"><strong>{item.name}</strong>{withDesc && <small>{item.description}</small>}</span>
      <span className="cn-link">{busy === item.app ? "…" : linkLabel(item)}</span>
    </button>
  );
  const searching = !!q || tab === "connected";
  const searchResults = pool.slice(0, visibleCount);
  return <div className="cn-page">
    {head("Connectors", () => backToPrevious(() => nav("/settings")))}
    <div className="cn-scroll">
      <div className="cn-search"><Search size={19} /><input aria-label="Search connectors" placeholder="Search" value={query} onChange={(e) => { setQuery(e.target.value); setVisibleCount(30); }} /></div>
      <div className="cn-segment" role="tablist" aria-label="Connector filter">
        <button type="button" role="tab" aria-selected={tab === "available"} data-active={tab === "available"} onClick={() => setTab("available")}>Available</button>
        <button type="button" role="tab" aria-selected={tab === "connected"} data-active={tab === "connected"} onClick={() => setTab("connected")}>Connected</button>
      </div>
      {error && <p className="cn-note" role="alert">{error}</p>}
      {searching ? <>
        {searchResults.length
          ? <section className="cn-card">{searchResults.map((item) => row(item))}</section>
          : <p className="cn-empty">{tab === "connected" ? "No connected apps yet" : "No apps match your search"}</p>}
        {visibleCount < pool.length && <div ref={moreRef} style={{ textAlign: "center", padding: 16 }}>
          <button type="button" className="cn-link" style={{ border: 0, background: "transparent", cursor: "pointer" }} onClick={() => setVisibleCount((c) => c + 30)}>More apps</button></div>}
      </> : <>
        {featured.length > 0 && <>
          <div className="cn-sec"><h2>Featured</h2></div>
          <section className="cn-card cn-featured">{featured.map((item) => row(item, true))}</section>
        </>}
        {SECTIONS.map((section) => {
          const items = pool.filter((item) => sectionOf(item) === section.name);
          if (!items.length) return null;
          const open = expanded === section.name;
          return <div key={section.name}>
            <div className="cn-sec"><h2>{section.name}</h2>
              {items.length > 5 && <button type="button" onClick={() => setExpanded(open ? "" : section.name)}>{open ? "Show less" : "See all"} <ChevronRight size={16} /></button>}
            </div>
            <section className="cn-card">{(open ? items.slice(0, 60) : items.slice(0, 5)).map((item) => row(item))}</section>
          </div>;
        })}
      </>}
    </div>
  </div>;
}

export default function CeyoAppsSettings() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const parts = pathname.split("/");
  const appId = parts[3] ? decodeURIComponent(parts[3]) : undefined;
  return <Apps nav={(to) => navigate(to)} appId={appId} sub={parts[4]} />;
}

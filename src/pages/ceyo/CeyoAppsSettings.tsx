import { memo, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Check, ChevronLeft, ChevronRight, ChevronsUpDown, Search, X } from "lucide-react";
import { toast } from "sonner";
import { integrations as CATALOG, type Integration } from "@/lib/integrationsData";
import { disconnectIntegration, loadIntegrationConnections, loadIntegrationPermissions, loadToolkitCatalog, resolvePermissions, setIntegrationPermission, startIntegrationConnection, startOAuthAppConnection, waitForConnectionRefresh, integrationSlug, canonicalAppSlug, sameApp, type AppPermissions, type IntegrationAccount, type IntegrationPermissions, type NeedsOAuthApp, type PermissionMode } from "@/lib/integrationBackend";
import { IntegrationLogo, prefetchIntegrationIcons } from "@/components/chat/integrations/IntegrationRow";
import { CONNECTOR_SECTIONS, FEATURED_SLUGS, sectionBySlug, sectionOf, sortConnectors } from "@/lib/ceyo/connectorCategories";
import { getAuthState, subscribeAuthState } from "@/lib/authStore";
import { backToPrevious } from "@/hooks/useSmartBack";
import "@/styles/connectors.css";

type Nav = (to: string, opts?: { replace?: boolean }) => void;
/** Live catalogue cached for the session: reopening Connectors must not
 *  refetch/rebuild 2,259 rows (owner lag report Dec 12 02:29). */
let catalogCache: Integration[] | null = null;
const PAGE_SIZE = 30;
const HOME_PER_SECTION = 5;

const Logo = memo(function Logo({ item, size, large, priority }: { item: Integration; size: number; large?: boolean; priority?: boolean }) {
  return <span className={large ? "cn-logo cn-logo-lg" : "cn-logo"}><IntegrationLogo item={item} size={size} priority={priority} /></span>;
});

/** Memoised row: defined outside the page so rows (and their logos) do not
 *  remount on every render/keystroke. */
const ConnectorRow = memo(function ConnectorRow({ item, connected, featured, onOpen }: {
  item: Integration; connected?: boolean; featured?: boolean; onOpen: (app: string) => void;
}) {
  // Whole row is the tap target — no Connect/View button clutter (owner
  // Dec 12 02:46). Connected state is a subtle check only.
  return (
    <button type="button" className={featured ? "cn-row cn-row-featured" : "cn-row"}
      aria-label={connected ? `${item.name}, connected` : item.name}
      onClick={() => onOpen(item.app)}>
      <Logo item={item} size={featured ? 54 : 42} priority={featured} />
      <span className="cn-row-copy"><strong>{item.name}</strong>{featured && <small>{item.description}</small>}</span>
      {item.available === false
        ? <span className="cn-row-state">Unavailable</span>
        : connected
          ? <span className="cn-connected-check" aria-hidden="true"><Check size={13} strokeWidth={3} /></span>
          : !featured && <ChevronRight size={18} className="cn-row-chevron" aria-hidden="true" />}
    </button>
  );
});
/** Allow / Ask / Deny selector opening an options menu (reference UI). */
function PermSelector({ label, value, onChange }: { label: string; value: PermissionMode; onChange: (mode: PermissionMode) => void }) {
  const [open, setOpen] = useState(false);
  const text = value === "allow" ? "Allow" : value === "ask" ? "Ask" : "Deny";
  return (
    <span className="cn-menu-wrap">
      <button type="button" className="cn-select-btn" aria-label={label} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        {text}<ChevronsUpDown size={15} />
      </button>
      {open && <>
        <button type="button" className="cn-menu-backdrop" aria-label="Close menu" onClick={() => setOpen(false)} />
        <span className="cn-menu" role="menu" aria-label={`${label} options`}>
          {(["allow", "ask", "deny"] as PermissionMode[]).map((mode) => (
            <button key={mode} type="button" role="menuitemradio" aria-checked={value === mode}
              onClick={() => { setOpen(false); onChange(mode); }}>
              <span>{mode === "allow" ? "Allow" : mode === "ask" ? "Ask" : "Deny"}</span>
              {value === mode && <Check size={16} />}
            </button>
          ))}
        </span>
      </>}
    </span>
  );
}
let appsCache: { ownerId: string | null; updatedAt: number; connected: Record<string, boolean>; accounts: IntegrationAccount[] } | null = null;

function Apps({ nav, appId, sub, categorySlug }: { nav: Nav; appId?: string; sub?: string; categorySlug?: string }) {
  const ownerId = getAuthState().userId;
  if (appsCache?.ownerId !== ownerId) appsCache = null;
  const [connected, setConnectedState] = useState<Record<string, boolean>>(appsCache?.connected || {});
  const [accounts, setAccountsState] = useState<IntegrationAccount[]>(appsCache?.accounts || []);
  const setConnected = (v: Record<string, boolean>) => { appsCache = { ownerId, updatedAt: Date.now(), connected: v, accounts: appsCache?.accounts || [] }; setConnectedState(v); };
  const setAccounts = (v: IntegrationAccount[]) => { appsCache = { ownerId, updatedAt: Date.now(), connected: appsCache?.connected || {}, accounts: v }; setAccountsState(v); };
  const [error, setError] = useState("");
  const [tab, setTab] = useState<"available" | "connected">("available");
  const [busy, setBusy] = useState("");
  const [query, setQuery] = useState("");
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [oauthNeeds, setOauthNeeds] = useState<NeedsOAuthApp | null>(null);
  const [clientId, setClientId] = useState("");
  const [clientSecret, setClientSecret] = useState("");
  const [perms, setPerms] = useState<IntegrationPermissions>({});
  const [autoApprove, setAutoApprove] = useState<string[]>([]);
  const [menuFor, setMenuFor] = useState("");
  const moreRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const homeScrollRef = useRef(0);
  // Home/detail/category share one .cn-scroll node, so its scrollTop used
  // to carry over: opening an app after scrolling the list landed mid-page
  // with the hero off-screen and the Connect button clipped at the top
  // (owner screenshot Dec 12 03:46). Detail/category always start at the
  // top; returning home restores where the list was.
  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = appId || categorySlug ? 0 : homeScrollRef.current;
  }, [appId, categorySlug]);
  const [catalog, setCatalog] = useState<Integration[]>(catalogCache || CATALOG);
  const catalogRef = useRef(catalog);
  catalogRef.current = catalog;
  useEffect(() => {
    let live = true;
    // Static catalogue paints instantly; the 2,259-row live catalogue
    // loads at idle so opening the page never blocks on fetch+parse.
    if (!catalogCache) {
      const load = () => { if (live) loadToolkitCatalog(CATALOG).then((items) => { if (live && items.length) { catalogCache = items; setCatalog(items); } }).catch(() => { /* keep static catalogue */ }); };
      if ("requestIdleCallback" in window) (window as any).requestIdleCallback(load, { timeout: 1500 });
      else setTimeout(load, 300);
    }
    loadIntegrationPermissions().then((r) => { if (live) { setPerms(r.permissions as IntegrationPermissions); setAutoApprove(r.autoApproveApps); } }).catch(() => { /* defaults apply */ });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const refresh = async (): Promise<boolean> => {
    try { const state = await loadIntegrationConnections(catalogRef.current); setConnected(state.connectedApps); setAccounts(state.accounts); setError(state.providerWarning || ""); return !state.providerWarning; } catch (e) { setError(e instanceof Error ? e.message : "Could not load accounts"); return false; }
  };
  useEffect(() => {
    // Detail page always re-checks real connection state; home may use the
    // 30s cache. Never show a stale/fake connected account.
    if (appId || !appsCache || Date.now() - appsCache.updatedAt > 30_000) void refresh();
    const unsubscribe = subscribeAuthState((state) => { if (state.userId !== ownerId) appsCache = null; });
    return () => { unsubscribe(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ownerId, appId]);

  useEffect(() => {
    const el = moreRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) setVisibleCount((c) => c + PAGE_SIZE);
    }, { rootMargin: "600px" });
    io.observe(el);
    return () => io.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visibleCount, query, tab, categorySlug]);
  const finishConnect = async (item: Integration, popup: Window | null, before: number) => {
    // Also wait when popup is null: on Android the connect page opened in
    // the external browser, so polling is how we learn it finished.
    await waitForConnectionRefresh(async () => {
      const state = await loadIntegrationConnections(catalogRef.current);
      setConnected(state.connectedApps); setAccounts(state.accounts);
      return state.accounts.filter((a) => sameApp(a.app, item.app) && a.status === "ACTIVE").length > before;
    }, popup);
    toast.success(`${item.name} connected`);
    await refresh();
  };
  const toggle = async (item: Integration) => {
    setBusy(item.app);
    try {
      const before = accounts.filter((a) => sameApp(a.app, item.app) && a.status === "ACTIVE").length;
      const result = await startIntegrationConnection(item);
      if (result.mode === "needs_oauth_app") { setOauthNeeds(result.needsOAuthApp); return; }
      if (result.mode === "redirect") return; // navigating to the provider in this tab
      await finishConnect(item, result.popup, before);
    } catch (error) { toast.error(error instanceof Error ? error.message : "Could not connect"); } finally { setBusy(""); }
  };
  const submitOAuthApp = async (item: Integration) => {
    if (!clientId.trim() || !clientSecret.trim()) { toast.error("Enter both the Client ID and Client Secret"); return; }
    setBusy(item.app);
    try {
      const before = accounts.filter((a) => sameApp(a.app, item.app) && a.status === "ACTIVE").length;
      const result = await startOAuthAppConnection(item, clientId.trim(), clientSecret.trim());
      setClientSecret(""); setOauthNeeds(null);
      if (result.mode === "redirect") return;
      await finishConnect(item, result.popup, before);
    } catch (error) { toast.error(error instanceof Error ? error.message : "Could not connect"); } finally { setBusy(""); }
  };
  const disconnect = (item: Integration, account: IntegrationAccount) => {
    setMenuFor(""); setBusy(item.app);
    // Optimistic: the row disappears at once; refresh reconciles.
    setAccounts(accounts.filter((a) => a.id !== account.id));
    void disconnectIntegration(item, account.id)
      .then(async () => { toast.success(`${item.name} disconnected`); await refresh(); })
      .catch(async (e) => { toast.error(e instanceof Error ? e.message : "Could not disconnect"); await refresh(); })
      .finally(() => setBusy(""));
  };
  const changePermission = async (item: Integration, kind: keyof AppPermissions, mode: PermissionMode) => {
    const slug = integrationSlug(item.app);
    setPerms((prev) => ({ ...prev, [slug]: { ...(prev[slug] || {}), [kind]: mode } }));
    try { await setIntegrationPermission(item.app, kind, mode); }
    catch (e) { toast.error(e instanceof Error ? e.message : "Could not save permission"); }
  };

  // Match by canonical identity too: the URL may carry the static slug
  // (google_sheets / vercel) while the live catalogue row is googlesheets /
  // vercel_mcp — exact match dropped the user back to the list mid-open.
  const detailIndex = useMemo(() => {
    const map = new Map<string, Integration>();
    for (const item of catalog) { map.set(item.app, item); map.set(item.id, item); if (!map.has(canonicalAppSlug(item.app))) map.set(canonicalAppSlug(item.app), item); }
    return map;
  }, [catalog]);
  const detail = appId ? detailIndex.get(appId) || detailIndex.get(canonicalAppSlug(appId)) : undefined;
  // Only a real ACTIVE Composio account counts as connected. INITIATED /
  // EXPIRED leftovers from abandoned connect attempts must never render as
  // a connected account (owner bug Dec 12 02:31).
  const detailAccounts = detail ? accounts.filter((a) => sameApp(a.app, detail.app) && a.status === "ACTIVE") : [];
  const accountLabel = (account: IntegrationAccount) =>
    account.label && !/^[a-z0-9_]+-[a-z0-9]{6,}$/i.test(account.label) ? account.label : detail?.name || account.label;
  const isConnected = (item: Integration) => !!(connected[item.app] || connected[canonicalAppSlug(item.app)]);

  const head = (title: string, back: () => void) => (
    <div className="cn-head">
      <button type="button" className="cn-round" aria-label="Back" onClick={back}><ChevronLeft size={22} /></button>
      <h1>{title}</h1><span style={{ width: 40 }} />
    </div>
  );

  const deferredQuery = useDeferredValue(query);
  const openApp = useCallback((app: string) => nav(`/settings/apps/${encodeURIComponent(app)}`), [nav]);
  const searchText = useMemo(() => new Map<string, string>(catalog.map((i) => [i.id,
    [i.name, i.description, i.app, i.id, i.category, ...(i.categories || []), i.domain || ""].join(" ").toLowerCase().replace(/[\s_-]+/g, "")])), [catalog]);
  const sectionSlugOf = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of catalog) map.set(item.id, sectionOf(item).slug);
    return map;
  }, [catalog]);
  const q = deferredQuery.trim().toLowerCase();
  const connectedKey = useMemo(() => Object.keys(connected).filter((k) => connected[k]).sort().join(","), [connected]);
  // Sort once per catalogue/connected-set; searching only filters the
  // pre-sorted list (no 2,259-row localeCompare sort per keystroke).
  const sortedCatalog = useMemo(() => sortConnectors(catalog, (item) => !!(connected[item.app] || connected[canonicalAppSlug(item.app)])),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [catalog, connectedKey]);
  const qWords = q.split(/[\s_-]+/).filter(Boolean);
  const pool = useMemo(() => sortedCatalog.filter((item) =>
    (!q || qWords.every((w) => (searchText.get(item.id) || "").includes(w))) && (tab === "available" || isConnected(item))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sortedCatalog, q, tab, connectedKey, searchText]);
  useEffect(() => {
    const popular = [
      ...FEATURED_SLUGS.map((slug) => catalog.find((i) => integrationSlug(i.app) === slug)).filter((i): i is Integration => !!i),
      ...catalog.filter((i) => isConnected(i)),
      ...pool.slice(0, 18),
    ];
    prefetchIntegrationIcons([...new Map(popular.map((i) => [i.app, i])).values()]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [catalog, connectedKey]);
  const featured = useMemo(() => FEATURED_SLUGS
    .map((slug) => catalog.find((i) => integrationSlug(i.app) === slug))
    .filter((i): i is Integration => !!i), [catalog]);
  const sectionsWithItems = useMemo(() => {
    const bySlug = new Map<string, Integration[]>();
    for (const item of pool) {
      const slug = sectionSlugOf.get(item.id) || "";
      const list = bySlug.get(slug); if (list) list.push(item); else bySlug.set(slug, [item]);
    }
    return CONNECTOR_SECTIONS
      .map((section) => ({ section, items: bySlug.get(section.slug) || [] }))
      .filter(({ items }) => items.length > 0);
  }, [pool, sectionSlugOf]);

  // ── App detail page (one page: accounts + permissions + disconnect).
  // The old /permissions sub-route renders this same page.
  if (detail) {
    const slug = integrationSlug(detail.app);
    const p = resolvePermissions(perms, slug, autoApprove);
    const hasAccount = detailAccounts.length > 0;
    const needsOAuthForm = detail.available !== false && (detail.authType === "oauth_app" || (!!oauthNeeds && sameApp(oauthNeeds.slug, detail.app)));
    const selector = (kind: keyof AppPermissions, label: string) => (
      <PermSelector label={label} value={p[kind]} onChange={(mode) => void changePermission(detail, kind, mode)} />
    );
    const permRow = (title: string, subText: string, control: React.ReactNode, dim = false) => (
      <div className={dim ? "cn-perm-row cn-dim" : "cn-perm-row"} key={title}>
        <div className="cn-perm-copy"><strong>{title}</strong>{subText && <small>{subText}</small>}</div>{control}
      </div>
    );
    const focusOAuthForm = () => { const el = document.getElementById("cn-oauth-client-id"); el?.scrollIntoView({ behavior: "smooth", block: "center" }); window.setTimeout(() => el?.focus(), 350); };
    const addBtn = <button type="button" className="cn-link" style={{ border: 0, background: "transparent", cursor: "pointer" }} disabled={busy === detail.app} onClick={() => needsOAuthForm ? focusOAuthForm() : void toggle(detail)}>Add</button>;
    const permControl = (kind: keyof AppPermissions, label: string) => hasAccount ? selector(kind, label) : addBtn;
    return <div className="cn-page">
      {head("", () => backToPrevious(() => nav("/settings/apps", { replace: true })))}
      <div className="cn-scroll" ref={scrollRef}>
        <div className="cn-detail-hero">
          <Logo item={detail} size={76} large priority /><h2>{detail.name}</h2><p>{detail.description}</p>
        </div>
        {error && <p className="cn-note" role="alert">{error}</p>}
        {hasAccount ? <>
          <p className="cn-label">Accounts</p>
          <section className="cn-card" aria-label="Accounts">
            {detailAccounts.map((account) => (
              <div className="cn-perm-row" key={account.id}>
                <span className="cn-avatar" aria-hidden="true">{accountLabel(account).trim()[0]?.toUpperCase() || "?"}</span>
                <div className="cn-perm-copy"><strong dir="auto">{accountLabel(account)}</strong>
                  <small>Connected</small></div>
                {menuFor === account.id
                  ? <button type="button" className="cn-disconnect-inline" aria-label={`Disconnect ${accountLabel(account)}`} disabled={!!busy} onClick={() => disconnect(detail, account)}><X size={16} />Disconnect</button>
                  : <button type="button" className="cn-dots" aria-label={`Account options ${accountLabel(account)}`} aria-haspopup="menu" onClick={() => setMenuFor(account.id)}>•••</button>}
              </div>
            ))}
            {detail.available !== false && (
              <button type="button" className="cn-row" disabled={busy === detail.app} onClick={() => needsOAuthForm ? focusOAuthForm() : void toggle(detail)}>
                <span className="cn-row-copy"><strong className="cn-add">{busy === detail.app ? "…" : "Add new account"}</strong></span>
              </button>
            )}
          </section>
        </> : detail.available !== false && !needsOAuthForm && (
          <button type="button" className="cn-connect-big" disabled={busy === detail.app} onClick={() => void toggle(detail)}>
            {busy === detail.app ? "…" : `Connect ${detail.name}`}
          </button>
        )}
        <p className="cn-label">Read permissions</p>
        <section className="cn-card" aria-label="Read permissions">
          {permRow(`Access ${detail.name} data`, hasAccount ? "" : "Needs additional access", permControl("read", "Access data"), !hasAccount)}
          {permRow("Search and list", hasAccount ? "" : "Needs additional access", permControl("read", "Search and list"), !hasAccount)}
        </section>
        <p className="cn-label">Write and delete permissions</p>
        <section className="cn-card" aria-label="Write and delete permissions">
          {permRow("Create and edit", hasAccount ? "" : "Needs additional access", permControl("write", "Create and edit"), !hasAccount)}
          {permRow("Send on your behalf", hasAccount ? "" : "Needs additional access", permControl("write", "Send on your behalf"), !hasAccount)}
          {permRow("Delete and move to trash", "Needs additional access", addBtn, true)}
        </section>
        <p className="cn-label">Background actions</p>
        <section className="cn-card" aria-label="Background actions">
          {permRow("Background sync", "", selector("background", "Background sync"))}
        </section>
        {detail.available === false && <p className="cn-note">This app can't be connected yet.</p>}
        {detail.available !== false && detail.authType === "own_credentials" && !hasAccount && <p className="cn-note">You'll enter your own API key on the secure connect page.</p>}
        {needsOAuthForm && <>
          <p className="cn-note">{detail.name} connects through your own developer app. Create an app in {detail.name}'s developer settings, then paste its Client ID and Client Secret here. They are sent only to the connection service and never stored by Ceyo.{(oauthNeeds?.docsUrl || detail.docsUrl) && <> <a href={oauthNeeds?.docsUrl || detail.docsUrl} target="_blank" rel="noreferrer">How to create the app</a></>}</p>
          <div className="cn-oauth">
            <input id="cn-oauth-client-id" aria-label="Client ID" placeholder="Client ID" autoComplete="off" value={clientId} onChange={(e) => setClientId(e.target.value)} />
            <input aria-label="Client Secret" placeholder="Client Secret" type="password" autoComplete="off" value={clientSecret} onChange={(e) => setClientSecret(e.target.value)} />
          </div>
          <button type="button" className="cn-connect-big" disabled={busy === detail.app} onClick={() => void submitOAuthApp(detail)}>{busy === detail.app ? "…" : hasAccount ? "Add account" : "Connect"}</button>
        </>}
        {hasAccount && <div className="cn-disconnect">
          <button type="button" disabled={!!busy} onClick={() => detailAccounts.forEach((a) => disconnect(detail, a))}>Disconnect</button>
        </div>}
      </div>
    </div>;
  }

  // ── Connectors home + category page ───────────────────────────────────
  // All heavy work (search index, section map, sort of 2,259 apps) is
  // memoised and keyed on the deferred query, so typing/scrolling never
  // re-sorts the catalogue on the main thread.
  const searchBox = (
    <div className="cn-search"><Search size={19} /><input aria-label="Search connectors" placeholder="Search" value={query} onChange={(e) => { setQuery(e.target.value); setVisibleCount(PAGE_SIZE); }} /></div>
  );
  // Paginated list (50/page) with infinite scroll; only rendered rows mount
  // logos, and logos lazy-load — the full catalogue never hits the DOM.
  const listWithMore = (items: Integration[], emptyText: string) => <>
    {items.length
      ? <section className="cn-card">{items.slice(0, visibleCount).map((item) => (
          <ConnectorRow key={item.id} item={item} connected={isConnected(item)} onOpen={openApp} />
        ))}</section>
      : <p className="cn-empty">{emptyText}</p>}
    {visibleCount < items.length && <div ref={moreRef} style={{ textAlign: "center", padding: 16 }}>
      <button type="button" className="cn-link" style={{ border: 0, background: "transparent", cursor: "pointer" }} onClick={() => setVisibleCount((c) => c + PAGE_SIZE)}>More apps</button></div>}
  </>;

  const category = categorySlug ? sectionBySlug(categorySlug) : undefined;
  if (categorySlug) {
    const items = category ? pool.filter((item) => sectionSlugOf.get(item.id) === category.slug) : [];
    return <div className="cn-page">
      {head(category?.name || "Category", () => backToPrevious(() => nav("/settings/apps", { replace: true })))}
      <div className="cn-scroll" ref={scrollRef}>
        {searchBox}
        {error && <p className="cn-note" role="alert">{error}</p>}
        {listWithMore(items, q ? "No apps match your search" : "No apps in this category yet")}
      </div>
    </div>;
  }

  const searching = !!q || tab === "connected";
  return <div className="cn-page">
    {head("Connect apps", () => backToPrevious(() => nav("/settings", { replace: true })))}
    <div className="cn-scroll" ref={scrollRef} onScroll={(e) => { homeScrollRef.current = e.currentTarget.scrollTop; }}>
      {searchBox}
      <div className="cn-segment" role="tablist" aria-label="Connector filter">
        <button type="button" role="tab" aria-selected={tab === "available"} data-active={tab === "available"} onClick={() => setTab("available")}>Available ({catalog.length})</button>
        <button type="button" role="tab" aria-selected={tab === "connected"} data-active={tab === "connected"} onClick={() => setTab("connected")}>Connected ({catalog.filter((item) => isConnected(item)).length})</button>
      </div>
      {error && <p className="cn-note" role="alert">{error}</p>}
      {searching ? listWithMore(pool, tab === "connected" ? "No connected apps yet" : "No apps match your search") : <>
        {featured.length > 0 && <>
          <div className="cn-sec"><h2>Featured</h2></div>
          <section className="cn-card cn-featured">{featured.map((item) => (
            <ConnectorRow key={item.id} item={item} connected={isConnected(item)} featured onOpen={openApp} />
          ))}</section>
        </>}
        {sectionsWithItems.map(({ section, items }) => (
          <div key={section.slug} className="cn-sec-wrap">
            <div className="cn-sec"><h2>{section.name}</h2>
              {items.length > HOME_PER_SECTION && <button type="button" onClick={() => nav(`/settings/apps/category/${section.slug}`)}>See all <ChevronRight size={16} /></button>}
            </div>
            <section className="cn-card">{items.slice(0, HOME_PER_SECTION).map((item) => (
              <ConnectorRow key={item.id} item={item} connected={isConnected(item)} onOpen={openApp} />
            ))}</section>
          </div>
        ))}
      </>}
    </div>
  </div>;
}

export default function CeyoAppsSettings() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const nav = useCallback((to: string, opts?: { replace?: boolean }) => navigate(to, opts), [navigate]);
  const parts = pathname.split("/");
  if (parts[3] === "category") return <Apps nav={nav} categorySlug={parts[4] ? decodeURIComponent(parts[4]) : ""} />;
  const appId = parts[3] ? decodeURIComponent(parts[3]) : undefined;
  return <Apps nav={nav} appId={appId} sub={parts[4]} />;
}

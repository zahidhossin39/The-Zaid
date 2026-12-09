// Sky Shot download links. One unauthenticated call to the GitHub releases
// list picks the newest published desktop release (tag v*, not a draft, not
// a pre-release; CI creates drafts and the owner publishes them), then fills
// every [data-sky-*] slot on the page. The markup ships pointing at the
// releases page, so with no JS, a failed request or a missing file, every
// button still leads somewhere that works.
//
// Asset names come from tauri-action with productName "Sky Shot" (Windows,
// macOS) and "skyshot" (Linux, tauri.linux.conf.json):
//   Sky.Shot_<v>_x64-setup.exe        Windows installer (+ .sig for the updater)
//   Sky.Shot_<v>_universal.dmg        one macOS build for Apple Silicon and Intel
//   Sky.Shot_universal.app.tar.gz     macOS updater bundle (never offered here)
//   skyshot_<v>_amd64.AppImage / .deb, skyshot-<v>-1.x86_64.rpm, latest.json

export const REPO = "zahidhossin39/SkyShot";
export const SOURCE_URL = `https://github.com/${REPO}`;
export const RELEASES_URL = `${SOURCE_URL}/releases/latest`;
export const ALL_RELEASES_URL = `${SOURCE_URL}/releases`;
export const ISSUES_URL = `${SOURCE_URL}/issues`;
export const LICENSE_URL = `${SOURCE_URL}/blob/main/LICENSE`;
// Not CODE_SIGNING_POLICY.md: it still claims SignPath signing, which was turned down.
export const SECURITY_URL = `${SOURCE_URL}/blob/main/SECURITY.md#privacy--security-architecture`;
export const INSTALL_SH = `https://raw.githubusercontent.com/${REPO}/main/install.sh`;
export const CMD_CURL = `curl -fsSL ${INSTALL_SH} | sh`;
export const CMD_BREW = "brew install --cask zahidhossin39/tap/skyshot";
/** The stable address phones are sent to ("Send the link to my computer"). */
export const PAGE_URL = "https://zaidhossain.com/skyshot/";
const PAGE_SHORT = PAGE_URL.replace(/^https:\/\//, "").replace(/\/$/, "");
const API_URL = `https://api.github.com/repos/${REPO}/releases?per_page=20`;
const CACHE_KEY = "sky-release-v1";
const CACHE_MS = 10 * 60 * 1000; // unauthenticated API: 60 requests/hour per IP
const TIMEOUT_MS = 8000;
/** show the download count only once it means something */
export const DOWNLOADS_MIN = 1000;

export type OS = "windows" | "mac" | "linux" | "android" | "ios";
type Desktop = "windows" | "mac" | "linux";
type Asset = { name: string; url: string; size: number; sha256?: string };
type Pick = { tag: string; published_at: string; html_url: string; note: string; assets: Asset[] };
type Picks = { desktop: Pick | null; downloads: number };
type GhAsset = { name: string; size: number; browser_download_url: string; download_count?: number; digest?: string | null };
type GhRelease = {
  tag_name: string; published_at: string | null; html_url: string; body?: string | null;
  draft?: boolean; prerelease?: boolean; assets?: GhAsset[];
};

const OS_LABEL: Record<Desktop, string> = { windows: "Windows", mac: "Mac", linux: "Linux" };
// what the main button says before the API answers
const INTERIM: Record<Desktop, string> = {
  windows: "Installer · Windows 10 and 11",
  mac: "Apple Silicon and Intel · macOS 10.15+",
  linux: "AppImage · x86_64",
};
const TYPE: Record<Desktop, string> = { windows: "Installer", mac: "Universal .dmg", linux: "AppImage" };

// ---- small helpers ----
const $$ = <T extends Element = HTMLElement>(sel: string) => [...document.querySelectorAll<T>(sel)];
const setText = (sel: string, v: string) => $$(sel).forEach((el) => (el.textContent = v));
const mb = (bytes: number) => `${Math.max(1, Math.round(bytes / 1048576))} MB`;
const date = (iso: string) =>
  new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

// ---- asset matching: every test anchors on the real installer extension, so
// signatures (.sig), the updater bundle (.app.tar.gz) and latest.json never match ----
const isExe = (n: string) => /-setup\.exe$/i.test(n);
const isDmg = (n: string) => /\.dmg$/i.test(n);
const isAppImage = (n: string) => /\.AppImage$/i.test(n);
const isDeb = (n: string) => /\.deb$/i.test(n);
const isRpm = (n: string) => /\.rpm$/i.test(n);
const isInstaller = (n: string) => isExe(n) || isDmg(n) || isAppImage(n) || isDeb(n) || isRpm(n);

export const pick = {
  windows: (a: Asset[]) => a.find((x) => /_x64-setup\.exe$/i.test(x.name)) ?? a.find((x) => isExe(x.name)),
  mac: (a: Asset[]) => a.find((x) => isDmg(x.name) && /universal/i.test(x.name)) ?? a.find((x) => isDmg(x.name)),
  linux: (a: Asset[]) => a.find((x) => isAppImage(x.name) && /amd64|x86_64/i.test(x.name)) ?? a.find((x) => isAppImage(x.name)),
  deb: (a: Asset[]) => a.find((x) => isDeb(x.name) && /amd64/i.test(x.name)) ?? a.find((x) => isDeb(x.name)),
  rpm: (a: Asset[]) => a.find((x) => isRpm(x.name) && /x86_64/i.test(x.name)) ?? a.find((x) => isRpm(x.name)),
};

// ---- OS detection (same rules as the Silent Voice page) ----
export function detectOS(): OS | null {
  const nav = navigator as Navigator & { userAgentData?: { platform?: string; mobile?: boolean } };
  const ua = navigator.userAgent;
  const hint = (nav.userAgentData?.platform || "").toLowerCase();
  if (hint === "android" || /Android/i.test(ua)) return "android";
  if (hint === "ios" || /iPhone|iPad|iPod/i.test(ua)) return "ios";
  // iPadOS reports itself as a Mac; touch gives it away
  if (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) return "ios";
  if (nav.userAgentData?.mobile) return null;
  // ChromeOS reports "Linux"; there is no build for it, so it gets every file
  if (/\bCrOS\b/.test(ua) || /chrome ?os/.test(hint)) return null;
  const p = (hint || navigator.platform || ua).toLowerCase();
  if (p.includes("win")) return "windows";
  if (p.includes("mac")) return "mac";
  if (p.includes("linux") || p.includes("x11")) return "linux";
  return null;
}

/** Any phone or small tablet: Sky Shot is a desktop app, so the page offers to send itself to a computer. */
export function isPhone(os: OS | null): boolean {
  const nav = navigator as Navigator & { userAgentData?: { mobile?: boolean } };
  return os === "android" || os === "ios" || !!nav.userAgentData?.mobile || /Mobi|IEMobile|Opera Mini/i.test(navigator.userAgent);
}

// ---- fetching ----
async function fetchWithTimeout(url: string, init: RequestInit = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

const newestFirst = (a: GhRelease, b: GhRelease) => Date.parse(b.published_at || "") - Date.parse(a.published_at || "");

/** The release body starts with the tag's one-line note (release.yml); anything after the first blank line is boilerplate. */
const firstParagraph = (body?: string | null) => (body || "").split(/\r?\n\s*\r?\n/)[0].replace(/\s+/g, " ").trim().slice(0, 240);

export function choose(list: GhRelease[]): Picks {
  const live = list.filter((r) => r && !r.draft && !r.prerelease && r.published_at && typeof r.tag_name === "string");
  const d = live
    .filter((r) => /^v\d/i.test(r.tag_name) && (r.assets || []).some((x) => isInstaller(x.name)))
    .sort(newestFirst)[0];
  let downloads = 0;
  for (const r of list) {
    if (!r || r.draft) continue;
    for (const x of r.assets || []) if (isInstaller(x.name) && Number.isFinite(x.download_count)) downloads += Math.max(0, x.download_count!);
  }
  return {
    desktop: d ? {
      tag: d.tag_name,
      published_at: d.published_at || "",
      html_url: d.html_url,
      note: firstParagraph(d.body),
      assets: (d.assets || []).filter((x) => isInstaller(x.name)).map((x) => {
        const m = /^sha256:([0-9a-f]{64})$/i.exec(x.digest || "");
        return { name: x.name, url: x.browser_download_url, size: x.size, ...(m ? { sha256: m[1].toLowerCase() } : {}) };
      }),
    } : null,
    downloads,
  };
}

async function getPicks(): Promise<Picks> {
  try {
    const hit = JSON.parse(sessionStorage.getItem(CACHE_KEY) || "null");
    if (hit && Date.now() - hit.t < CACHE_MS && hit.p) return hit.p;
  } catch { /* storage blocked: just fetch */ }
  const res = await fetchWithTimeout(API_URL, { headers: { Accept: "application/vnd.github+json" } });
  if (!res.ok) throw new Error(`GitHub ${res.status}`);
  const list = await res.json();
  if (!Array.isArray(list)) throw new Error("Unexpected releases shape");
  const p = choose(list);
  try { sessionStorage.setItem(CACHE_KEY, JSON.stringify({ t: Date.now(), p })); } catch { /* ignore */ }
  return p;
}

// ---- status: one polite announcement per download block ----
function announce(scope: Element | null, msg: string) {
  const status = scope?.querySelector<HTMLElement>("[data-sky-status]");
  if (!status) return;
  status.textContent = msg;
  window.clearTimeout(Number(status.dataset.t || 0));
  status.dataset.t = String(window.setTimeout(() => (status.textContent = ""), 6000));
}

/** Show a short message in place of the button's second line (or a link's text) for a few seconds. */
function tell(a: HTMLElement, msg: string) {
  announce(a.closest("[data-sky-scope]"), msg);
  const shown = a.querySelector<HTMLElement>("[data-sky-meta], [data-sky-label]") ?? a;
  if (shown.dataset.skyWas === undefined) shown.dataset.skyWas = shown.textContent || "";
  shown.textContent = msg;
  shown.classList.add("is-told");
  window.clearTimeout(Number(shown.dataset.skyT || 0));
  shown.dataset.skyT = String(window.setTimeout(() => {
    shown.textContent = shown.dataset.skyWas || "";
    delete shown.dataset.skyWas;
    shown.classList.remove("is-told");
  }, 6000));
}

// ---- phones: "Send the link to my computer" ----
async function shareLink(e: MouseEvent) {
  const a = e.currentTarget as HTMLElement;
  const data = { title: "Sky Shot", text: "Sky Shot, a free screenshot app for Windows, Mac and Linux", url: PAGE_URL };
  const canShare = typeof navigator.share === "function" && (!navigator.canShare || navigator.canShare(data));
  const canCopy = !!navigator.clipboard?.writeText;
  if (!canShare && !canCopy) {
    if (a.tagName === "BUTTON") tell(a, `Open ${PAGE_SHORT} on your computer.`);
    return; // a link keeps going to the releases page
  }
  e.preventDefault();
  if (canShare) {
    try {
      await navigator.share(data);
      return;
    } catch (err) {
      if ((err as DOMException)?.name === "AbortError") return;
    }
  }
  try {
    await navigator.clipboard.writeText(PAGE_URL);
    tell(a, "Link copied. Send it to yourself.");
  } catch {
    tell(a, `Open ${PAGE_SHORT} on your computer.`);
  }
}

function setMain(href: string, file: boolean) {
  $$<HTMLAnchorElement>("[data-sky-main]").forEach((a) => {
    a.href = href;
    a.toggleAttribute("download", file);
  });
}

// ---- "Your download has started": the three steps that matter next ----
const ICON_CHECK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>';
const ICON_X = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>';
const k = (...keys: string[]) => keys.map((x) => `<kbd>${x}</kbd>`).join(" ");

export function doneSteps(os: Desktop, file: string): { steps: string[]; note?: string } {
  const f = `<b class="skydone-file">${esc(file)}</b>`;
  const issues = `<a href="${ISSUES_URL}" target="_blank" rel="noopener noreferrer">tell me what breaks</a>`;
  switch (os) {
    case "windows": return { steps: [
      `Open ${f} from your Downloads folder.`,
      `If Windows says it protected your PC (the installer isn't code-signed yet), choose <b>More info</b>, then <b>Run anyway</b>.`,
      `Press ${k("Ctrl", "PrtSc")} and drag an area. Where Windows doesn't keep ${k("PrtSc")} for the Snipping Tool, that key alone works; Settings shows which one is active.`,
    ] };
    case "mac": return { steps: [
      `Open ${f} and drag Sky Shot into Applications.`,
      `The first time you open it, macOS blocks it once (it isn't notarized yet): open <b>System Settings › Privacy &amp; Security</b> and choose <b>Open Anyway</b>.`,
      `Press ${k("Option", "S")}. Allow <b>Screen Recording</b> when it asks. After each update, macOS asks for it again.`,
    ], note: `Early: not much tested on a real Mac yet. If something looks off, ${issues}.` };
    case "linux": return { steps: [
      `Run <code>chmod +x</code> on ${f}, then open it. Or use the install command below, which picks the .deb or .rpm for your distro.`,
      `Press ${k("Ctrl", "PrtSc")}. On Wayland your desktop asks once to confirm the keys; where it can't, bind a key to <code>skyshot --capture</code>.`,
      `On GNOME, the tray icon needs the <b>AppIndicator</b> extension.`,
    ], note: `Early: not much tested on real Linux desktops yet. If something looks off, ${issues}.` };
  }
}

let doneId = 0;

/** Keep everything above the button still when the panel opens in a vertically centred hero. */
function pinSection(scope: HTMLElement) {
  const sec = scope.closest<HTMLElement>("section");
  if (!sec || sec.dataset.skyPinned !== undefined) return;
  const cs = getComputedStyle(sec);
  const grid = cs.display.includes("grid") && cs.alignItems === "center";
  if (!grid) return;
  const child = [...sec.children].find((el) => el.contains(scope)) as HTMLElement | undefined;
  if (!child) return;
  const top = child.getBoundingClientRect().top - sec.getBoundingClientRect().top - parseFloat(getComputedStyle(child).marginTop || "0");
  sec.dataset.skyPinned = "";
  sec.style.paddingTop = `${top}px`;
  sec.style.alignItems = "start";
  sec.style.alignContent = "start";
}
function unpinSection(scope: HTMLElement) {
  const sec = scope.closest<HTMLElement>("section");
  if (!sec || sec.dataset.skyPinned === undefined) return;
  delete sec.dataset.skyPinned;
  for (const p of ["paddingTop", "alignItems", "alignContent"] as const) sec.style[p] = "";
}

function showDone(trigger: HTMLAnchorElement, os: Desktop) {
  const scope = trigger.closest<HTMLElement>("[data-sky-scope]");
  const slot = scope?.querySelector<HTMLElement>("[data-sky-done]");
  if (!scope || !slot) return;
  const href = trigger.href;
  const file = decodeURIComponent(href.split("/").pop() || "the file");
  if (slot.dataset.href === href && !slot.hidden) return;
  slot.dataset.href = href;
  const { steps, note } = doneSteps(os, file);
  const id = `skydone-${++doneId}`;
  slot.innerHTML = `<div class="skydone" role="group" aria-labelledby="${id}">
    <div class="skydone-head">
      <span class="skydone-check">${ICON_CHECK}</span>
      <p class="skydone-title" id="${id}">Your download has started</p>
      <button type="button" class="skydone-x" aria-label="Close the install steps">${ICON_X}</button>
    </div>
    <ol class="skydone-steps">${steps.map((s) => `<li>${s}</li>`).join("")}</ol>
    ${note ? `<p class="skydone-note">${note}</p>` : ""}
    <p class="skydone-foot"><span>Download didn't start? <a href="${esc(href)}" download>Try again</a></span><a href="${ISSUES_URL}" target="_blank" rel="noopener noreferrer">Report a problem</a></p>
  </div>`;
  pinSection(scope);
  scope.querySelectorAll<HTMLElement>("[data-sky-done-hide]").forEach((el) => (el.hidden = true));
  slot.hidden = false;
  scope.classList.add("is-done");
  slot.querySelector(".skydone-x")?.addEventListener("click", () => hideDone(scope, trigger));
  // keep the whole panel (Try again, Report a problem) on screen
  requestAnimationFrame(() => slot.scrollIntoView({ block: "nearest", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }));
  if (!slot.dataset.told) {
    slot.dataset.told = "1";
    announce(scope, `Your download has started. Next steps for ${OS_LABEL[os]} are below the button.`);
  }
}

function hideDone(scope: HTMLElement, trigger: HTMLElement) {
  const slot = scope.querySelector<HTMLElement>("[data-sky-done]");
  if (slot) { slot.hidden = true; slot.innerHTML = ""; delete slot.dataset.href; }
  scope.querySelectorAll<HTMLElement>("[data-sky-done-hide]").forEach((el) => (el.hidden = false));
  scope.classList.remove("is-done");
  unpinSection(scope);
  trigger.focus({ preventScroll: true });
}

function armDone(os: OS | null) {
  if (os !== "windows" && os !== "mac" && os !== "linux") return;
  $$<HTMLAnchorElement>("[data-sky-main]").forEach((a) => a.addEventListener("click", (e) => {
    if (e.defaultPrevented || !a.hasAttribute("download")) return; // a releases page, not a file
    showDone(a, os);
  }));
  addEventListener("resize", () => $$<HTMLElement>("[data-sky-scope].is-done").forEach(unpinSection), { passive: true });
}

function armOtherDone() {
  document.addEventListener("click", (e) => {
    const a = (e.target as Element).closest?.<HTMLAnchorElement>("a[data-sky-file-os]");
    if (!a || e.defaultPrevented) return;
    showDone(a, a.dataset.skyFileOs as Desktop);
  });
}

// ---- copy buttons (install commands, checksums) ----
function armCopy() {
  document.addEventListener("click", async (e) => {
    const b = (e.target as Element).closest?.<HTMLButtonElement>("[data-sky-copy]");
    if (!b) return;
    const label = b.querySelector<HTMLElement>("[data-sky-copy-label]") ?? b;
    const text = b.dataset.skyCopy || "";
    const scope = b.closest("[data-sky-copy-scope]");
    const live = scope?.querySelector<HTMLElement>("[data-sky-copy-status]");
    try {
      await navigator.clipboard.writeText(text);
      label.textContent = "Copied";
      if (live) live.textContent = "Copied to the clipboard.";
    } catch {
      // no clipboard: select the text so it can be copied by hand
      const code = b.parentElement?.querySelector("code");
      if (code) {
        const r = document.createRange();
        r.selectNodeContents(code);
        getSelection()?.removeAllRanges();
        getSelection()?.addRange(r);
      }
      label.textContent = "Selected";
      if (live) live.textContent = "Couldn't reach the clipboard. The text is selected: copy it with your keyboard.";
    }
    b.classList.add("is-copied");
    window.setTimeout(() => { label.textContent = "Copy"; b.classList.remove("is-copied"); if (live) live.textContent = ""; }, 2000);
  });
}

// ---- other platforms under the button ----
type Link = { label: string; href: string; os?: Desktop };
function fillOthers(os: OS | null, d: Pick) {
  const a = d.assets;
  const page = d.html_url;
  const win = pick.windows(a), mac = pick.mac(a), img = pick.linux(a), deb = pick.deb(a), rpm = pick.rpm(a);
  const L: Record<string, Link> = {
    windows: { label: "Windows", href: win?.url ?? page, os: win ? "windows" : undefined },
    mac: { label: "Mac (early)", href: mac?.url ?? page, os: mac ? "mac" : undefined },
    linux: { label: "Linux AppImage (early)", href: img?.url ?? page, os: img ? "linux" : undefined },
    deb: { label: ".deb", href: deb?.url ?? page, os: deb ? "linux" : undefined },
    rpm: { label: ".rpm", href: rpm?.url ?? page, os: rpm ? "linux" : undefined },
  };
  // the hero keeps its row short: the other two systems, then all files
  const hero: Link[] =
    os === "windows" ? [L.mac, L.linux]
    : os === "mac" ? [L.windows, L.linux]
    : os === "linux" ? [...(deb ? [{ ...L.deb, label: "Debian / Ubuntu (.deb)" }] : []), ...(rpm ? [{ ...L.rpm, label: "Fedora / openSUSE (.rpm)" }] : []), L.windows, L.mac]
    : [L.windows, L.mac, L.linux];
  // a file link gets the same "Your download has started" steps, for its own system
  const li = (o: Link) => `<li><a href="${esc(o.href)}"${o.os ? ` download data-sky-file-os="${o.os}"` : ""}>${esc(o.label)}</a></li>`;
  const all = `<li><a href="${esc(page)}" target="_blank" rel="noopener noreferrer">All files</a></li>`;
  $$("[data-sky-others]").forEach((ul) => (ul.innerHTML = hero.map(li).join("") + all));

  // the per-OS file links in the install notes
  $$<HTMLAnchorElement>("[data-sky-file]").forEach((el) => {
    const x = (pick as Record<string, (a: Asset[]) => Asset | undefined>)[el.dataset.skyFile || ""]?.(a);
    if (!x) return;
    el.href = x.url;
    el.setAttribute("download", "");
    const sz = el.querySelector<HTMLElement>("[data-sky-file-size]");
    if (sz) sz.textContent = mb(x.size);
  });
}

// ---- checksums, download count, newest release note ----
const SUM_KIND = (n: string) =>
  isExe(n) ? "Installer" : isDmg(n) ? ".dmg" : isAppImage(n) ? "AppImage" : isDeb(n) ? ".deb" : isRpm(n) ? ".rpm" : n;

function fillSums(d: Pick) {
  const a = d.assets;
  const files: Record<Desktop, (Asset | undefined)[]> = {
    windows: [pick.windows(a)],
    mac: [pick.mac(a)],
    linux: [pick.linux(a), pick.deb(a), pick.rpm(a)],
  };
  $$("[data-sky-sum]").forEach((li) => {
    const list = (files[li.dataset.skySum as Desktop] ?? []).filter((x): x is Asset => !!x?.sha256);
    if (!list.length) return;
    li.innerHTML = `<span class="skyx-sum-h">SHA-256</span>` + list.map((x) =>
      `<span class="skyx-sum-row" data-sky-copy-scope><span class="skyx-sum-k">${esc(SUM_KIND(x.name))}</span>` +
      `<code title="${x.sha256}">${x.sha256!.slice(0, 12)}…${x.sha256!.slice(-12)}</code>` +
      `<button type="button" class="skyx-copy skyx-copy--sm" data-sky-copy="${x.sha256}" aria-label="Copy the SHA-256 of ${esc(x.name)}"><span data-sky-copy-label>Copy</span></button>` +
      `<span class="sr-only" role="status" data-sky-copy-status></span></span>`).join("");
    li.hidden = false;
  });
}

function fillDownloads(n: number) {
  if (!(n >= DOWNLOADS_MIN)) return;
  $$("[data-sky-downloads]").forEach((el) => {
    el.textContent = `Downloaded ${n.toLocaleString("en-US")} times.`;
    el.hidden = false;
  });
}

/** A release newer than the page's static list gets its own line on top, from its one-line note. */
function fillNotes(version: string, d: Pick) {
  $$("[data-sky-notes]").forEach((list) => {
    if (list.querySelector(`[data-sky-notes-v="${version}"]`) || !d.note) return;
    const li = document.createElement("li");
    li.dataset.skyNotesV = version;
    li.innerHTML = `<span class="skyx-up-v">v${esc(version)} <time datetime="${esc(d.published_at.slice(0, 10))}">${esc(date(d.published_at))}</time></span><p class="skyx-up-text">${esc(d.note)}</p>`;
    list.insertBefore(li, list.firstChild);
  });
}

// ---- the whole thing ----
export type ReleaseState = { version?: string; os: OS | null };

export async function initRelease(): Promise<ReleaseState> {
  const os = detectOS();
  const root = document.documentElement;
  root.dataset.skyOs = os ?? "unknown";
  const phone = isPhone(os);
  armCopy();

  if (phone) {
    // Sky Shot is a desktop app: the main button sends this page to a computer
    root.dataset.skyPhone = "";
    setText("[data-sky-os-label]", "Send the link to my computer");
    setText("[data-sky-meta]", "For Windows, Mac and Linux");
    setMain(ALL_RELEASES_URL, false);
    $$<HTMLElement>("[data-sky-main], [data-sky-send]").forEach((b) => b.addEventListener("click", shareLink));
    return { os };
  }

  armDone(os);
  armOtherDone();
  if (os === "windows" || os === "mac" || os === "linux") {
    setText("[data-sky-os-label]", `Download for ${OS_LABEL[os]}`);
    setText("[data-sky-meta]", INTERIM[os]);
  }

  let picks: Picks;
  try {
    picks = await getPicks();
  } catch {
    root.dataset.skyRelease = "failed";
    setText("[data-sky-meta]", "Latest release on GitHub");
    return { os };
  }
  const d = picks.desktop;
  const version = d && /^v\d+(\.\d+)*/i.test(d.tag) ? d.tag.replace(/^v/i, "") : undefined;
  if (!d || !version) {
    root.dataset.skyRelease = "failed";
    setText("[data-sky-meta]", "Latest release on GitHub");
    return { os };
  }

  setText("[data-sky-version]", `v${version}`);
  setText("[data-sky-date]", date(d.published_at));
  $$<HTMLTimeElement>("time[data-sky-date]").forEach((t) => (t.dateTime = d.published_at.slice(0, 10)));
  $$<HTMLAnchorElement>("[data-sky-release-link]").forEach((a) => (a.href = d.html_url));

  const main = os === "windows" || os === "mac" || os === "linux" ? pick[os](d.assets) : undefined;
  setMain(main?.url ?? d.html_url, !!main);
  if (main && (os === "windows" || os === "mac" || os === "linux")) setText("[data-sky-meta]", `v${version} · ${TYPE[os]} · ${mb(main.size)}`);
  else setText("[data-sky-meta]", `v${version} · all files on GitHub`);

  fillOthers(os, d);
  fillSums(d);
  fillDownloads(picks.downloads);
  fillNotes(version, d);
  root.dataset.skyRelease = "ok";
  return { version, os };
}

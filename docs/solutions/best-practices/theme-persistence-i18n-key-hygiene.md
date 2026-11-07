---
title: "Theme persistence, BYOK key hygiene, and i18n parity in a WXT/React MV3 extension"
date: 2026-07-04
last_updated: 2026-11-01
category: best-practices
module: "theme / i18n / storage layer / provider config messaging"
problem_type: best_practice
component: tooling
severity: medium
applies_when:
  - "Building a WXT + React Chrome MV3 extension with persisted UI state"
  - "Keeping stored BYOK secrets out of page code while accepting newly entered keys"
  - "Showing provider configuration status without exposing stored API keys"
  - "Localizing with Chrome native browser.i18n alongside JS message constants"
  - "Implementing cross-tab preference sync through worker-owned storage.onChanged and sanitized runtime messages"
tags: [wxt, mv3, theme-persistence, fouc, i18n, chrome-storage, byok, worker-message]
---

# Theme persistence, BYOK key hygiene, and i18n parity in a WXT/React MV3 extension

## Context

A multi-reviewer code review (ce-code-review) on a freshly built dark-theme + bilingual-i18n feature surfaced 10 findings spanning correctness, security, reliability, and testability. None were P0/P1, but several partially broke the feature's core UX contract or breached the project's own documented security invariant. The fixes — committed across two review-labelled commits — encode a set of durable practices for any WXT/React MV3 extension that persists UI state, holds secrets, or localizes via Chrome's native i18n. This doc captures those practices so the next feature in this area gets them right on the first pass.

The repo conventions (AGENTS.md): use the typed `browser` global, not `chrome`; persisted BYOK API keys live only in `chrome.storage.local` and are read **only** by the background service worker. The options UI may temporarily hold and send the newly entered key, but it never reads stored plaintext keys or the `providerKeys` map.

## Guidance

### 1. Apply persisted UI theme without violating MV3 CSP

A theme preference read inside a React `useEffect` applies **after** the first paint, so a user with a persisted `pref='dark'` on a light OS sees a white→dark flash on every cold reload. In Chrome MV3 extension pages, do **not** solve this with inline `<script>`: the default extension CSP blocks inline execution and the page logs `Executing inline script violates ... script-src`.

Use a packaged module script plus a CSS system-theme fallback instead:

```html
<!-- entrypoints/<page>/index.html <head> -->
<script type="module" src="../shared/theme-init.ts"></script>
```

```ts
// entrypoints/shared/theme-init.ts
void browser.storage.local.get('themePref').then((got) => {
  const pref = got.themePref;
  // Validate pref, then write document.documentElement.dataset.theme.
});
```

```css
/* entrypoints/shared/tokens.css */
@media (prefers-color-scheme: dark) {
  :root:not([data-theme]) {
    /* dark tokens */
  }
}

:root[data-theme="dark"] {
  /* same dark tokens */
}
```

The module script is served from the extension package (`script-src 'self'`), so it satisfies MV3 CSP. It should read only `themePref`, never `get(null)`, to avoid materializing BYOK `providerKeys` in page memory. The CSS fallback gives dark-OS users a correct system-theme first paint. Because the storage read is asynchronous, applying an explicit stored preference before React is best-effort rather than a deterministic paint barrier; the React hook then takes over `data-theme` maintenance after mount.

### 2. Scope storage reads from page code (BYOK key hygiene)

A storage accessor that does `browser.storage.local.get(null)` materializes the **entire** store — including secrets — into whichever context calls it. Even if the function only returns a scalar, the full object (e.g. `providerKeys`) transits page-realm memory. This breaches a "keys read only by worker" invariant even though no key is *returned*.

```ts
// ❌ getThemePref() used readAll() -> get(null): providerKeys landed in page memory
const all = await readAll();
return all[THEME_KEY];

// ✅ scope the read to only the key needed
const got = await browser.storage.local.get(THEME_KEY);
return got[THEME_KEY];
```

Rule: every storage accessor should scope its `get()` to the specific key or key set it needs. Page code must never use `get(null)`, and worker code should not use it as a convenience when a precise key set expresses the real dependency.

### 3. Put provider configuration status and key writes behind worker messages

For BYOK secrets, "do not return the key" is not enough. A page-side helper that calls `browser.storage.local.get('providerKeys')` still materializes every stored key into the page realm. That includes status helpers like `hasKey()` and "configured provider" lists, and write helpers like `setKey()` when they read the existing key map before writing one entry.

Keep the page-to-worker contract explicitly declassified:

```ts
// lib/messaging.ts
export type ProviderConfigReply = {
  configuredProviderIds: ProviderId[];
  activeProviderId: ProviderId | null;
  activeSourceId: SourceId;
  sourceOrder: SourceId[];
  sourceHidden: SourceId[];
};

export type ProtocolMap = {
  getProviderConfig(): Promise<ProviderConfigReply>;
  setActiveSource(sourceId: SourceId): Promise<void>;
  saveProviderKey(data: { providerId: ProviderId; key: string }): Promise<void>;
};
```

Note: this example is a subset of the current contract — `ProtocolMap` now carries 42 messages and `ProviderConfigReply` has grown well beyond the five fields shown (later additions include `keyedProviderIds` (splits "configured" into usable vs actually-keyed now that keyless providers exist, `lib/messaging.ts:77`), `siteInstances` (renamed from `siteEngines` in schema v10), `customEngines`, `providerMaxResults`, `groupConfig`, `providerInstances`, `aggregate` (the desensitized aggregate-search snapshot), `aiAutoEnter`, and `flatLayoutFewSources`); see `lib/messaging.ts` for the current shape.

Then implement the storage reads and writes only in the background gateway:

```ts
// lib/gateway/search-core.ts — illustrative of the worker-injection pattern; the live handler now
// reads all keys in one batch via `getProviderConfigSnapshot()` (lib/storage/snapshot.ts) rather
// than this five-field `Promise.all`, but the boundary discipline is unchanged.
export async function handleGetProviderConfig(): Promise<ProviderConfigReply> {
  await getSchemaReady();
  const [configuredProviderIds, activeProviderId, activeSourceId, sourceOrder, sourceHidden] = await Promise.all([
    getConfiguredProviderIds(),
    getActiveProviderId(),
    getActiveSourceId(),
    getSourceOrder(),
    getSourceHidden(),
  ]);
  return { configuredProviderIds, activeProviderId, activeSourceId, sourceOrder, sourceHidden };
}

export async function handleSaveProviderKey(providerId: ProviderId, key: string): Promise<void> {
  await setKey(providerId, key);
}
```

The UI should consume only the sanitized status and send only the key the user is currently typing:

```tsx
// entrypoints/options/App.tsx
const config = await sendMessage('getProviderConfig', undefined);
setConfiguredProviderIds(config.configuredProviderIds);

// components/KeyInput.tsx
await sendMessage('saveProviderKey', { providerId: provider.id, key: val });
```

This preserves the unavoidable setting-page behavior (the page temporarily holds the new key the user entered) while preventing the page from reading previously stored keys.

### 4. Hide unconfigured providers in provider execution surfaces, not configuration surfaces

Provider availability has different UI meanings depending on whether the surface executes a provider search or selects a broader source/default:

- **Provider execution surfaces** should show only configured providers, so users cannot select a provider that will immediately fail with `keyMissing`.
- **Source/default surfaces** may combine configured providers with keyless engines. Engines such as Google/Bing do not need API keys, so a source-level selector should not disappear just because no BYOK provider is configured.
- **Configuration surfaces** (`KeyInput` rows) must show all known providers, including unconfigured ones, or users lose the path to configure a new provider.

The storage-side active-provider fallback should match the provider-only contract: a stored active provider only wins if it is known **and usable** (`isProviderUsable`: has a key, or the adapter declares `keyOptional` for a keyless free tier); otherwise fall back via the two-tier `preferredProviderFallback` — the first keyed provider in registry order, then the first keyless provider (`lib/providers/registry.ts:42-53`) — or `null` when none exists. A separate source-level fallback can continue to a keyless engine after provider fallbacks are exhausted.

```ts
// lib/storage/source-graph-store.ts:35-41
export async function getActiveProviderId(): Promise<ProviderId | null> {
  const got = await browser.storage.local.get([ACTIVE_KEY, KEYS_KEY]);
  const stored = got[ACTIVE_KEY];
  const keys = (got[KEYS_KEY] ?? {}) as Record<string, string>;
  if (isKnownProvider(stored) && isProviderUsable(stored, keys)) return stored;
  return preferredProviderFallback(keys) ?? null;
}
```

### 5. Derive derived state; don't dispatch it from multiple sites

When a value (`resolved` theme) is a pure function of inputs (`pref` + system preference), derive it with `useMemo` rather than calling `setResolved` from three different effects. Multiple write sites are the shape that drifts: an effect, a listener, and an optimistic handler can each compute from a stale snapshot.

```ts
// inputs as state; systemDark is its own state so matchMedia changes re-trigger
const [pref, setPrefState] = useState<ThemePref>('auto');
const [systemDark, setSystemDark] = useState(() => systemPrefersDark());

// single derived value, single DOM-write effect
const resolved = useMemo(() => resolve(pref, systemDark), [pref, systemDark]);
useEffect(() => { document.documentElement.dataset.theme = resolved; }, [resolved]);
```

### 6. Roll back optimistic state when persistence fails

`void persistPref(next)` with no rejection handler gives an unhandled rejection **and** silent state/storage divergence: the UI shows the new value, storage keeps the old one, `onChanged` never fires, and the UI silently reverts on reload with no signal.

```ts
const setPref = (next: ThemePref) => {
  const prev = pref;
  setPrefState(next);                          // optimistic
  void persistPref(next).catch(() => setPrefState(prev));  // roll back on failure
};
```

### 7. Guard every `window.matchMedia` call site, not just one helper

If a `systemPrefersDark()` helper guards against missing `matchMedia`, every **other** call site of `window.matchMedia` in the same module needs the same guard. One unguarded call throws synchronously during React commit; with no ErrorBoundary anywhere, that unmounts the whole tree to a blank page. An inconsistency between a guarded helper and an unguarded call site three lines away is the tell that the guard was forgotten, not deliberately trusted.

```ts
useEffect(() => {
  if (pref !== 'auto') return;
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return; // ← don't skip this
  const mql = window.matchMedia('(prefers-color-scheme: dark)');
  ...
}, [pref]);
```

### 8. Add a structural parity test for multi-source i18n

Chrome-native i18n has three manually-synced sources: the JS message-name constants (`MSG`), `_locales/<default>/messages.json`, and `_locales/<other>/messages.json`. The `t()` fallback (`msg || messageName`) renders the **raw key name** to users when a key is missing or its `message` is empty — a silent production failure. Lock it with one structural test:

```ts
import { MSG } from '@/lib/i18n';
import zh from '../../public/_locales/zh_CN/messages.json';
import en from '../../public/_locales/en/messages.json';

it('every MSG constant exists in both locales', () => {
  for (const key of Object.values(MSG)) {
    expect(Object.keys(zh)).toContain(key);
    expect(Object.keys(en)).toContain(key);
  }
});
it('zh_CN and en have identical key sets', () => { /* diff keys */ });
it('no locale has an empty message value', () => { /* truthy check */ });
```

Also: in page/component tests, load the **real** `messages.json` for the i18n mock instead of hand-copying a subset string map — a subset map with a `?? name` fallback masks forgotten keys.

### 9. Test worker broadcasts and runtime subscribers; do not add page-side storage listeners

Only the background worker should receive the complete `StorageChange` record. It selects named preference keys, validates each scalar, and broadcasts a sanitized discriminated message. Page hooks subscribe to `browser.runtime.onMessage`; they do not observe `browser.storage.onChanged`, because an unrelated `providerKeys` change would otherwise enter page memory.

```ts
// background.ts: validate selected scalar changes, then broadcast only that value.
browser.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== 'local') return;
  const themePref = changes.themePref?.newValue;
  if (isThemePref(themePref)) {
    void broadcastUiPref({ type: 'uiPrefChanged', key: 'themePref', value: themePref });
  }
});

// useTheme.ts: page code receives only the typed preference message.
const listener = (message: unknown) => {
  if (isUiPrefChangedMessage(message) && message.key === 'themePref') {
    setPrefState(message.value);
  }
};
browser.runtime.onMessage.addListener(listener);
return () => browser.runtime.onMessage.removeListener(listener);
```

The worker broadcast now covers five preference keys: `themePref`, `localePref`, `stylePref`, `serpBarPosition`, and `selectionSearchEnabled`.

Tests should capture the worker's storage listener separately from each hook's runtime listener. Fire typed `uiPrefChanged` messages to verify valid updates, invalid-value rejection, and cleanup; worker tests should also prove that unrelated storage changes are not broadcast.

## Why This Matters

Each class has a concrete observable consequence, not a theoretical one:

- **FOUC** partially breaks the theme feature's core contract — a "persisted manual dark mode" that flashes white on every reload reads as broken to the user.
- **Unscoped storage reads** put plaintext API keys in page-realm memory on every page mount, breaching the security invariant the storage module itself documents, widening the surface for any compromised page script. Provider config status and key writes are part of that boundary because both can otherwise read the `providerKeys` map.
- **Raw-key UI rendering** (missing i18n key) is a silent production failure — no test fails, the user just sees `error_service_unavailable` instead of localized text.
- **Unguarded `matchMedia`** blanks the entire page in any matchMedia-less context, with no recovery affordance (no ErrorBoundary).
- **Optimistic state without rollback** produces silent state/storage divergence that reverts on reload with no signal.
- **Untested worker broadcasts or runtime subscribers** leave cross-tab sync — a shipped, user-visible feature — with zero effective coverage and can accidentally weaken the page/secret boundary.

## When to Apply

- Any **WXT / Chrome MV3 React extension** with persisted UI state (theme, density, layout).
- Any **secret held in `chrome.storage.local`** where page code also accesses storage (BYOK, tokens).
- Any UI that needs a sanitized "configured / not configured" status for secrets stored outside the page context.
- Any **Chrome-native i18n** (`browser.i18n` + `_locales`) used alongside JS message constants or `__MSG_` manifest substitution.
- Any **cross-tab state sync** where the worker owns `storage.onChanged` and pages consume sanitized runtime messages, or any feature wired through event listeners you intend to test.
- Any **derived React state** computed from multiple asynchronous inputs.

## Examples

### Scoped storage read (before/after)

```ts
// before — pulls providerKeys into page memory
export async function getThemePref(): Promise<ThemePref> {
  const all = await readAll();               // browser.storage.local.get(null)
  const stored = all[THEME_KEY];
  return stored === 'light' || stored === 'dark' ? stored : 'auto';
}

// after — only the theme key transits page memory
export async function getThemePref(): Promise<ThemePref> {
  const got = await browser.storage.local.get(THEME_KEY);
  const stored = got[THEME_KEY];
  return stored === 'light' || stored === 'dark' ? stored : 'auto';
}
```

### Provider config over worker messages

```ts
// background.ts
onMessage('getProviderConfig', () => handleGetProviderConfig());
onMessage('saveProviderKey', ({ data }) => handleSaveProviderKey(data.providerId, data.key));
```

```tsx
// Search/options pages receive sanitized status only.
const config = await sendMessage('getProviderConfig', undefined);
setConfiguredProviderIds(config.configuredProviderIds);
setActive(config.activeSourceId);
```

### i18n parity test skeleton

```ts
describe('i18n locale parity', () => {
  it('every MSG constant exists in both locales', () => {
    for (const key of Object.values(MSG)) {
      expect(Object.keys(zh), `MSG key "${key}" missing from zh_CN`).toContain(key);
      expect(Object.keys(en), `MSG key "${key}" missing from en`).toContain(key);
    }
  });
  it('no locale has an empty message value (would fall back to raw key)', () => {
    for (const [key, entry] of Object.entries({ ...zh, ...en })) {
      expect((entry as { message?: string }).message, `${key} has empty message`).toBeTruthy();
    }
  });
});
```

## Related

- [Standardized provider/engine adapter layers](../architecture-patterns/standardized-provider-engine-adapter-layers.md) - provider adapter normalization and worker-side gateway shape; related security boundary (BYOK worker-only key flow).
- [Separate active search source from active BYOK provider](../architecture-patterns/separate-active-search-source-from-active-byok-provider.md) - why `activeSource` can include keyless engines while `activeProvider` stays provider-only.
- [Local search cache in MV3](../architecture-patterns/local-search-cache-mv3.md) - current worker-owned storage observation and sanitized UI-preference broadcast pattern.
- [Configuration preference pipeline](../architecture-patterns/config-preference-pipeline.md) - end-to-end checklist for durable preferences across storage and UI hosts.
- [Orthogonal UI style axes and distributed semantic color ownership](../design-patterns/orthogonal-style-axis-and-semantic-color-ownership.md) - extends the same lifecycle to an independent visual-language preference and categorical color system.
- [Project concepts](../../../CONCEPTS.md) - `BYOK`, `ProviderAdapter`, and `Provider Configuration Status` define the trust invariant and adapter contract referenced above.

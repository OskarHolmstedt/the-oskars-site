/**
 * @file Owns Supabase Authentication's Google sign-in flow and the shared
 * authenticated Supabase client used by the static application, plus an
 * isolated anonymous client for published-profile reads.
 *
 * Google Identity Services supplies an ID token, which Supabase exchanges
 * for a session with signInWithIdToken(). Overlapping sign-in renders share
 * one initialization; later renders use a fresh nonce, captured by their
 * credential callback. The module is loaded dynamically so pages that do
 * not need authentication do not load the client SDK.
 */

window.OSKARS_SUPABASE_SDK_VERSION = "2.112.4";
let supabaseModulePromise = null;
let supabaseClientInstance = null;
let supabasePublicClientInstance = null;
let googleIdentityScriptPromise = null;
let googleIdentityInitializationPromise = null;
let deliberateSignOutAt = 0;
const DELIBERATE_SIGN_OUT_WINDOW_MS = 5000;
let supabaseAuthResolutionPromise = null;

function supabaseSdkUrl() {
  return `https://esm.sh/@supabase/supabase-js@${OSKARS_SUPABASE_SDK_VERSION}`;
}

function reportSupabaseError(err) {
  console.error("Supabase:", err);
  window.showStorageStatus?.(String(err?.message || err), "error");
}

/**
 * Whether a real Supabase project has been configured for this
 * deployment.
 * @returns {boolean} True when supabase.config.js has loaded window.OSKARS_SUPABASE_CONFIG.
 */
window.oskarsSupabaseConfigured = function () {
  return Boolean(
    window.OSKARS_SUPABASE_CONFIG?.url &&
    (window.OSKARS_SUPABASE_CONFIG?.anonKey ||
      window.OSKARS_LOCAL_CONFIG?.supabaseServiceRoleKey ||
      window.OSKARS_LOCAL_CONFIG?.serviceRoleKey ||
      (typeof localStorage !== "undefined" &&
        localStorage.getItem("oskars-data-tools-service-role-key"))),
  );
};

function loadSupabaseModule() {
  if (supabaseModulePromise) return supabaseModulePromise;
  supabaseModulePromise = import(supabaseSdkUrl());
  return supabaseModulePromise;
}

function supabaseResilientFetch(url, options) {
  let fetchFn =
    (typeof window !== "undefined" && window.fetch?.bind(window)) ||
    (typeof globalThis !== "undefined" && globalThis.fetch);
  if (!fetchFn) return fetch(url, options);
  if (!window.withRetry) return fetchFn(url, options);
  // A dropped response cannot establish whether a mutation committed. Leave
  // POST RPCs and other writes to their callers, rather than replaying them.
  let method = String(options?.method || url?.method || "GET").toUpperCase();
  if (!["GET", "HEAD"].includes(method)) return fetchFn(url, options);
  let signal = options?.signal || url?.signal;
  return window.withRetry(
    async () => {
      if (signal?.aborted)
        throw signal.reason || new DOMException("Cancelled", "AbortError");
      let response = await fetchFn(url, options);
      if (
        response.status === 429 ||
        (response.status >= 502 && response.status <= 504)
      ) {
        throw Object.assign(
          new Error(`Supabase request failed with status ${response.status}`),
          { status: response.status },
        );
      }
      let text = await response.text();
      // The Response constructor rejects any body, even "", for these.
      let nullBodyStatus = [204, 205, 304].includes(response.status);
      return new Response(nullBodyStatus ? null : text, {
        status: response.status,
        statusText: response.statusText,
        headers: response.headers,
      });
    },
    {
      maxAttempts: 4,
      baseDelayMs: 300,
      maxDelayMs: 4000,
      shouldRetry(error) {
        if (signal?.aborted || error?.name === "AbortError") return false;
        let status = Number(error?.status || error?.statusCode);
        return (
          error instanceof TypeError ||
          /load failed|network connection|network request failed|failed to fetch/i.test(
            error?.message || "",
          ) ||
          error?.code === "ECONNRESET" ||
          error?.code === "ETIMEDOUT" ||
          status === 429 ||
          (status >= 502 && status <= 504)
        );
      },
    },
  );
}

/**
 * Returns the shared Supabase client instance, initializing it if
 * needed. Account operations share this instance so session storage and
 * token refresh have one owner; published profiles use a separate anonymous client.
 * @param {Object} [options] Optional configuration overrides.
 * @param {string} [options.serviceRoleKey] Optional service role key for admin workflows.
 * @param {string} [options.key] Alternative API key override.
 * @param {boolean} [options.forceNew] Whether to re-create the client instance.
 * @returns {Promise<{module: Object, client: Object}|null>} Null when unconfigured.
 */
window.ensureSupabaseClient = async function (options) {
  if (!window.oskarsSupabaseConfigured()) return null;
  let module = await loadSupabaseModule();
  let serviceRoleKey =
    options?.serviceRoleKey ||
    options?.key ||
    (window.__oskarsDataToolsStandalone
      ? window.OSKARS_LOCAL_CONFIG?.supabaseServiceRoleKey ||
        window.OSKARS_LOCAL_CONFIG?.serviceRoleKey ||
        (typeof localStorage !== "undefined"
          ? localStorage.getItem("oskars-data-tools-service-role-key")
          : null)
      : null);

  let key = serviceRoleKey || window.OSKARS_SUPABASE_CONFIG.anonKey;
  let isServiceRole = Boolean(serviceRoleKey && key === serviceRoleKey);

  if (!supabaseClientInstance || options?.forceNew) {
    supabaseClientInstance = module.createClient(
      window.OSKARS_SUPABASE_CONFIG.url,
      key,
      {
        global: {
          fetch: supabaseResilientFetch,
        },
        auth: {
          persistSession: !isServiceRole,
          autoRefreshToken: !isServiceRole,
          detectSessionInUrl: !isServiceRole,
        },
      },
    );
    if (!isServiceRole) {
      // Whatever resolveSupabaseAuthState() last resolved may no longer be
      // current the moment a real auth event fires - reset its cache so a
      // later call re-resolves instead of returning a stale answer forever
      // (found: nothing reset it at all, so a "signed-out" resolved before
      // sign-in completed would stick for the rest of the page's life).
      // Set up once here, rather than inside the public
      // onSupabaseAuthChange() below (which creates a new listener per
      // caller), so this holds even when nothing ever subscribes.
      supabaseClientInstance.auth.onAuthStateChange(() => {
        supabaseAuthResolutionPromise = null;
      });
    }
  }
  return { module, client: supabaseClientInstance };
};

/**
 * Resets the shared Supabase client instance and auth cache.
 * @returns {void}
 */
window.resetSupabaseClient = function () {
  supabaseClientInstance = null;
  supabaseAuthResolutionPromise = null;
};

/**
 * Returns an anonymous client for published profiles without reading or changing the account session.
 * @returns {Promise<{module: Object, client: Object}|null>} Null when unconfigured.
 */
window.ensureSupabasePublicClient = async function () {
  if (!window.oskarsSupabaseConfigured()) return null;
  let module = await loadSupabaseModule();
  if (!supabasePublicClientInstance) {
    supabasePublicClientInstance = module.createClient(
      window.OSKARS_SUPABASE_CONFIG.url,
      window.OSKARS_SUPABASE_CONFIG.anonKey,
      {
        global: {
          fetch: supabaseResilientFetch,
        },
        auth: {
          storageKey: "oskars-public-profile-auth",
          persistSession: false,
          autoRefreshToken: false,
          detectSessionInUrl: false,
        },
      },
    );
  }
  return { module, client: supabasePublicClientInstance };
};

let lastResolvedSupabaseUser = null;

/**
 * Returns the currently signed-in Supabase user, synchronously, or null.
 * Reads from the last-resolved session rather than making a network
 * call - callers that only need a one-off read don't pay for a round
 * trip. Resolve resolveSupabaseAuthState() (or let onSupabaseAuthChange()
 * fire once) before relying on this returning a fresh answer - mirrors
 * getFirebaseCurrentUser()'s same contract, including returning null
 * before either has run yet.
 * @returns {Object|null} Current Supabase user, or null when signed out, unconfigured, or not yet resolved.
 */
window.getSupabaseCurrentUser = function () {
  return lastResolvedSupabaseUser;
};

function loadGoogleIdentityScript() {
  if (window.google?.accounts?.id) return Promise.resolve();
  if (googleIdentityScriptPromise) return googleIdentityScriptPromise;
  googleIdentityScriptPromise = new Promise((resolve, reject) => {
    let script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.defer = true;
    script.onload = resolve;
    script.onerror = () =>
      reject(new Error("Could not load Google Identity Services."));
    document.head.appendChild(script);
  });
  return googleIdentityScriptPromise;
}

// Supabase's Google provider has "Skip nonce checks" off (the more secure
// default - the panel itself calls the alternative "less secure"), so it
// requires the ID token's nonce claim to match one it can verify. Google
// embeds whatever nonce initialize() is given straight into the token, so
// the raw value can't be reused as-is: hand Google a SHA-256 hash of a
// fresh random value, keep the raw value here, then hand the raw value to
// signInWithIdToken() so Supabase can hash it itself and compare. A stale
// or reused nonce is exactly the replay this exists to prevent, so a fresh
// one is generated on every initialize() call rather than cached once.
function generateNonce() {
  let bytes = new Uint8Array(32);
  window.crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

async function sha256Hex(value) {
  let digest = await window.crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(value),
  );
  return Array.from(new Uint8Array(digest), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}

async function handleGoogleCredentialForSupabase(response, rawNonce) {
  try {
    let ready = await window.ensureSupabaseClient();
    if (!ready) return;
    let { data, error } = await ready.client.auth.signInWithIdToken({
      provider: "google",
      token: response.credential,
      nonce: rawNonce,
    });
    if (error) throw error;
    lastResolvedSupabaseUser = data?.user || null;
  } catch (err) {
    reportSupabaseError(err);
  }
}

// Overlapping controls share one pending initialization. Its callback captures
// the raw nonce before any async credential exchange; later renders cannot
// change the nonce associated with an already-received response.
async function ensureSupabaseGoogleIdentityInitialized() {
  if (!window.oskarsSupabaseConfigured()) return false;
  let clientId = window.OSKARS_SUPABASE_CONFIG.googleWebClientId;
  if (!clientId) return false;
  if (!googleIdentityInitializationPromise) {
    googleIdentityInitializationPromise = (async () => {
      await loadGoogleIdentityScript();
      let rawNonce = generateNonce();
      let nonce = await sha256Hex(rawNonce);
      window.google.accounts.id.initialize({
        client_id: clientId,
        callback: (response) =>
          handleGoogleCredentialForSupabase(response, rawNonce),
        nonce,
      });
      return true;
    })().finally(() => {
      googleIdentityInitializationPromise = null;
    });
  }
  return googleIdentityInitializationPromise;
}

/**
 * Renders Google's own "Sign in with Google" button into the given
 * container once Google Identity Services is ready for the Supabase
 * client id specifically. A no-op if unconfigured (nothing renders,
 * including while googleWebClientId is still a placeholder) or the
 * container doesn't exist.
 * @param {Element} container Empty element to render the button into.
 */
window.renderGoogleSignInButtonForSupabase = async function (container) {
  if (!container) return;
  try {
    let ready = await ensureSupabaseGoogleIdentityInitialized();
    if (!ready) return;
    let compact = Boolean(
      container.closest?.(".app-header:not([data-account-landing])"),
    );
    container.innerHTML = "";
    window.google.accounts.id.renderButton(container, {
      theme: "outline",
      size: "medium",
      type: compact ? "icon" : "standard",
      shape: compact ? "circle" : "pill",
    });
  } catch (err) {
    reportSupabaseError(err);
  }
};

/**
 * Resolves Supabase's initial persisted authentication state once,
 * including explicit configuration, offline, timeout, and
 * initialization-failure cases - mirrors resolveFirebaseAuthState()'s
 * exact contract and status set.
 * @param {{timeoutMs?: number}} [options] Initial-state timeout override.
 * @returns {Promise<{status: 'signed-in'|'signed-out'|'unconfigured'|'offline'|'error', user?: Object, error?: string}>}
 */
window.resolveSupabaseAuthState = function (options = {}) {
  if (!window.oskarsSupabaseConfigured())
    return Promise.resolve({ status: "unconfigured" });
  if (supabaseAuthResolutionPromise) return supabaseAuthResolutionPromise;
  let timeoutMs =
    Number(options.timeoutMs) > 0 ? Number(options.timeoutMs) : 15000;
  supabaseAuthResolutionPromise = window
    .ensureSupabaseClient()
    .then(
      (ready) =>
        new Promise((resolve) => {
          let settled = false;
          let timeout = setTimeout(() => {
            if (settled) return;
            settled = true;
            resolve({
              status: window.navigator?.onLine === false ? "offline" : "error",
              error: "Timed out while checking the signed-in account.",
            });
          }, timeoutMs);
          ready.client.auth
            .getSession()
            .then(({ data, error }) => {
              if (settled) return;
              settled = true;
              clearTimeout(timeout);
              if (error) {
                resolve({
                  status:
                    window.navigator?.onLine === false ? "offline" : "error",
                  error: String(error.message || error),
                });
                return;
              }
              let user = data?.session?.user || null;
              lastResolvedSupabaseUser = user;
              resolve(
                user
                  ? { status: "signed-in", user }
                  : {
                      status:
                        window.navigator?.onLine === false
                          ? "offline"
                          : "signed-out",
                    },
              );
            })
            .catch((err) => {
              if (settled) return;
              settled = true;
              clearTimeout(timeout);
              resolve({
                status:
                  window.navigator?.onLine === false ? "offline" : "error",
                error: String(err?.message || err),
              });
            });
        }),
    )
    .catch((err) => {
      reportSupabaseError(err);
      return {
        status: window.navigator?.onLine === false ? "offline" : "error",
        error: String(err?.message || err),
      };
    });
  return supabaseAuthResolutionPromise;
};

/**
 * Signs the current user out, if Supabase is configured and initialized.
 * Stamps deliberateSignOutAt first so onSupabaseAuthChange's subscribers
 * can tell this apart from an unexpected sign-out, mirroring
 * signOutOfFirebase()'s exact contract.
 */
window.signOutOfSupabase = async function () {
  let ready = await window.ensureSupabaseClient();
  if (!ready) return;
  deliberateSignOutAt = Date.now();
  let { error } = await ready.client.auth.signOut();
  if (error) {
    reportSupabaseError(error);
    throw error;
  }
  lastResolvedSupabaseUser = null;
};

/**
 * Subscribes to sign-in state changes. A no-op (never calls back) when
 * Supabase isn't configured, mirroring onFirebaseAuthChange()'s exact
 * contract including the `deliberate` sign-out distinction.
 * @param {(user: Object|null, meta: {deliberate: boolean}) => void} callback
 * @returns {() => void} Unsubscribe function.
 */
window.onSupabaseAuthChange = function (callback) {
  if (!window.oskarsSupabaseConfigured()) return () => {};
  let unsubscribeFn = () => {};
  let cancelled = false;
  window
    .ensureSupabaseClient()
    .then((ready) => {
      if (!ready || cancelled) return;
      let { data } = ready.client.auth.onAuthStateChange((_event, session) => {
        let user = session?.user || null;
        lastResolvedSupabaseUser = user;
        callback(user, {
          deliberate:
            Boolean(user) ||
            Date.now() - deliberateSignOutAt < DELIBERATE_SIGN_OUT_WINDOW_MS,
        });
      });
      unsubscribeFn = () => data?.subscription?.unsubscribe?.();
    })
    .catch(reportSupabaseError);
  return () => {
    cancelled = true;
    unsubscribeFn();
  };
};

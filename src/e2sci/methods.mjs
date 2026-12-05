import { browserLoginMethodOf } from "../hooks.mjs"
import { BROWSER_ENV, LOGIN_URL, PROVIDER_NAME, SITE_FRAGMENT } from "./context.mjs"

const PROFILE_PREFIX = "magpie-e2sci-"

const READ_EXPRESSION = `(() => {
  const direct = localStorage.getItem("access_token") || localStorage.getItem("accessToken");
  if (direct) return JSON.stringify({ token: direct });
  for (const value of Object.values(localStorage)) {
    if (typeof value !== "string") continue;
    const matched = /"access_?[Tt]oken"\\s*:\\s*"([^"]+)"/.exec(value);
    if (matched) return JSON.stringify({ token: matched[1] });
  }
  return JSON.stringify({ token: "" });
})()`

export function methodsHook({ api }) {
  const verifyToken = async (token, { signal } = {}) => {
    const result = await api.fetchUserInfo({ accessToken: token }, { signal })
    if (!result.ok) return { ok: false, retryable: result.reason !== "auth", message: result.error }
    return {
      ok: true,
      account: result.data,
      metadata: { userId: String(result.data.id ?? ""), email: String(result.data.email ?? "") },
    }
  }

  return [
    browserLoginMethodOf({
      providerName: PROVIDER_NAME,
      profilePrefix: PROFILE_PREFIX,
      loginUrl: LOGIN_URL,
      browserEnv: BROWSER_ENV,
      siteFragment: SITE_FRAGMENT,
      readExpression: READ_EXPRESSION,
      verifyToken,
    }),
  ]
}
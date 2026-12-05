import { browserLoginMethodOf, localImportMethodOf } from "../hooks.mjs"
import { parseJsonText } from "../http.mjs"
import { importLocalCredentials, LOCAL_IMPORT_HINT } from "./local-import.mjs"
import {
  BROWSER_ENV,
  LOGIN_URL,
  PROVIDER_NAME,
  SITE_FRAGMENT,
  TOKEN_STORAGE_KEYS,
  USER_INFO_STORAGE_KEY,
} from "./context.mjs"

const PROFILE_PREFIX = "magpie-chatexcel-"

const READ_EXPRESSION = `JSON.stringify({
  token: ${JSON.stringify(TOKEN_STORAGE_KEYS)}.map((key) => localStorage.getItem(key)).find(Boolean) || "",
  user: localStorage.getItem(${JSON.stringify(USER_INFO_STORAGE_KEY)}) || ""
})`

export function methodsHook({ api }) {
  const verifyToken = async (token, { signal, storage, userId: userIdHint } = {}) => {
    const storedUser = storage?.user ? parseJsonText(storage.user) : null
    const userId = String(storedUser?.id ?? userIdHint ?? "")
    const result = await api.fetchUserInfo({ accessToken: token, userId }, { signal })
    if (!result.ok) return { ok: false, retryable: result.reason !== "auth", message: result.error }
    return {
      ok: true,
      account: result.data,
      metadata: { userId: String(result.data.id ?? userId), email: String(result.data.email ?? "") },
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
    localImportMethodOf({
      providerName: PROVIDER_NAME,
      importLocal: importLocalCredentials,
      hint: LOCAL_IMPORT_HINT,
      verifyToken,
    }),
  ]
}
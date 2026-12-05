import { createChatExcelPlugin } from "./src/chatexcel/index.mjs"
import { createE2SciPlugin } from "./src/e2sci/index.mjs"

export const ChatExcelAuthPlugin = async () => createChatExcelPlugin()

export const E2SciAuthPlugin = async () => createE2SciPlugin()
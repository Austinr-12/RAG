import { DefaultChatTransport, type UIMessage } from "ai";

// Why: POST /api/chat rejects any request without `conversationId` (it is how
// turns get persisted to the right thread). In AI SDK v7 extra request fields
// are a transport option — a top-level `body` on useChat is silently dropped.
// Building the transport in one small factory keeps the client/server request
// shape in a place a unit test can assert on (see chatTransport.test.ts).
export const CHAT_API_PATH = "/api/chat";

export function chatTransport(
  conversationId: string,
): DefaultChatTransport<UIMessage> {
  return new DefaultChatTransport<UIMessage>({
    api: CHAT_API_PATH,
    body: { conversationId },
  });
}

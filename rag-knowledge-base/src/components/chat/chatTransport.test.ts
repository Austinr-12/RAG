import { afterEach, describe, expect, it, vi } from "vitest";
import type { UIMessage } from "ai";
import { CHAT_API_PATH, chatTransport } from "./chatTransport";

// Why: the chat route answers 400 "Missing conversationId" unless the field
// is in the POST body. This pins the request shape the browser actually sends
// (the SDK's real transport, only `fetch` is stubbed), so a future SDK bump or
// refactor that drops the field fails here instead of in production.
const message: UIMessage = {
  id: "m1",
  role: "user",
  parts: [{ type: "text", text: "How long is the warranty?" }],
};

function stubFetch() {
  const fetchMock = vi.fn<typeof fetch>(
    async () =>
      new Response("data: [DONE]\n\n", {
        status: 200,
        headers: { "content-type": "text/event-stream" },
      }),
  );
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

describe("chatTransport", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("POSTs conversationId and the messages to /api/chat", async () => {
    const fetchMock = stubFetch();
    const conversationId = "cmfconversation0000000001";

    await chatTransport(conversationId).sendMessages({
      trigger: "submit-message",
      chatId: conversationId,
      messageId: undefined,
      messages: [message],
      abortSignal: undefined,
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(CHAT_API_PATH);
    expect(init?.method).toBe("POST");
    const body = JSON.parse(String(init?.body)) as {
      conversationId?: unknown;
      messages?: unknown;
    };
    expect(body.conversationId).toBe(conversationId);
    expect(body.messages).toEqual([message]);
  });

  it("binds each transport to its own conversation", async () => {
    const fetchMock = stubFetch();

    for (const id of ["cmfconversationaaaaaaaaa", "cmfconversationbbbbbbbbb"]) {
      await chatTransport(id).sendMessages({
        trigger: "submit-message",
        chatId: id,
        messageId: undefined,
        messages: [message],
        abortSignal: undefined,
      });
    }

    const sent = fetchMock.mock.calls.map(
      ([, init]) =>
        (JSON.parse(String(init?.body)) as { conversationId: string })
          .conversationId,
    );
    expect(sent).toEqual(["cmfconversationaaaaaaaaa", "cmfconversationbbbbbbbbb"]);
  });
});

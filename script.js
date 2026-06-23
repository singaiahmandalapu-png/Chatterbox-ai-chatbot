let state = {
  conversations: [],
  activeConvId: null,
  settings: {
    url: localStorage.getItem("ollama_url") || "http://localhost:11434",
    model: localStorage.getItem("ollama_model") || "llama3",
  },
};

const messagesEl = document.getElementById("messages");
const promptInput = document.getElementById("prompt-input");
const sendBtn = document.getElementById("send-btn");
const convListEl = document.getElementById("conversation-list");
const userNameEl = document.getElementById("user-name");
const newChatBtn = document.getElementById("new-chat-btn");
const settingsBtn = document.getElementById("settings-btn");
const settingsModal = document.getElementById("settings-modal");
const ollamaUrlInput = document.getElementById("ollama-url");
const ollamaModelInput = document.getElementById("ollama-model");
const settingsClose = document.getElementById("settings-close");
const connectionStatus = document.getElementById("connection-status");

// --- Settings ---
settingsBtn.addEventListener("click", () => {
  ollamaUrlInput.value = state.settings.url;
  ollamaModelInput.value = state.settings.model;
  settingsModal.classList.remove("hidden");
});

settingsClose.addEventListener("click", () => {
  state.settings.url = ollamaUrlInput.value.replace(/\/+$/, "");
  state.settings.model = ollamaModelInput.value.trim() || "llama3";
  localStorage.setItem("ollama_url", state.settings.url);
  localStorage.setItem("ollama_model", state.settings.model);
  settingsModal.classList.add("hidden");
  checkConnection();
});

settingsModal.querySelector(".modal-backdrop").addEventListener("click", () => {
  settingsClose.click();
});

// --- Connection check ---
async function checkConnection() {
  connectionStatus.classList.remove("error", "ok");
  connectionStatus.textContent = "Connecting...";
  try {
    const res = await fetch(`${state.settings.url}/api/tags`, {
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) throw new Error(res.statusText);
    const data = await res.json();
    const names = (data.models || []).map((m) => m.name);
    const hasModel = names.some((n) => n.startsWith(state.settings.model));
    connectionStatus.className = "ok";
    connectionStatus.innerHTML = hasModel
      ? `&#10003; connected (${state.settings.model})`
      : `&#10003; connected (model "${state.settings.model}" not found)`;
  } catch {
    connectionStatus.className = "error";
    connectionStatus.textContent = "&#10007; cannot reach Ollama — check Settings";
  }
}

// --- Storage ---
function saveConversations() {
  const data = state.conversations.map((c) => ({
    ...c,
    messages: c.messages || [],
  }));
  localStorage.setItem("chatterbox_conversations", JSON.stringify(data));
}

function loadConversations() {
  const raw = localStorage.getItem("chatterbox_conversations");
  state.conversations = raw ? JSON.parse(raw) : [];
}

function getConv(id) {
  return state.conversations.find((c) => c.id === id);
}

let nextId = 1;

function ensureIds() {
  for (const c of state.conversations) {
    if (c.id >= nextId) nextId = c.id + 1;
    if (!c.messages) c.messages = [];
    for (const m of c.messages) {
      if (m.id >= nextId) nextId = m.id + 1;
    }
  }
}

// --- Rendering ---
function renderConversations() {
  convListEl.innerHTML = state.conversations
    .map(
      (c) => `
      <div class="conv-item${c.id === state.activeConvId ? " active" : ""}" data-id="${c.id}">
        <span class="conv-title">${escapeHtml(c.title)}</span>
        <button class="conv-delete" data-id="${c.id}">&times;</button>
      </div>
    `
    )
    .join("");

  convListEl.querySelectorAll(".conv-item").forEach((el) => {
    el.addEventListener("click", (e) => {
      if (e.target.closest(".conv-delete")) return;
      switchConversation(Number(el.dataset.id));
    });
  });

  convListEl.querySelectorAll(".conv-delete").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const id = Number(btn.dataset.id);
      state.conversations = state.conversations.filter((c) => c.id !== id);
      if (state.activeConvId === id) {
        state.activeConvId = null;
        showEmptyState();
      }
      saveConversations();
      renderConversations();
    });
  });
}

function showEmptyState() {
  messagesEl.innerHTML =
    '<div class="empty-state"><strong>Chatterbox</strong>Select or create a conversation</div>';
}

function switchConversation(id) {
  state.activeConvId = id;
  renderConversations();
  const conv = getConv(id);
  renderMessages(conv ? conv.messages : []);
}

function createConversation() {
  const conv = {
    id: nextId++,
    title: "New Chat",
    messages: [],
    createdAt: new Date().toISOString(),
  };
  state.conversations.unshift(conv);
  saveConversations();
  renderConversations();
  switchConversation(conv.id);
}

newChatBtn.addEventListener("click", createConversation);

// --- Messages ---
function renderMessages(msgs) {
  if (!msgs || !msgs.length) {
    messagesEl.innerHTML =
      '<div class="empty-state"><strong>Chatterbox</strong>Send a message to start chatting</div>';
    return;
  }
  messagesEl.innerHTML = msgs
    .map(
      (m) => `
      <div class="message ${m.role}">
        ${m.role === "user" ? `<div class="msg-label">${escapeHtml(m.user_name || "user")}</div>` : ""}
        ${escapeHtml(m.content)}
      </div>
    `
    )
    .join("");
  messagesEl.scrollTop = messagesEl.scrollHeight;
}

async function sendMessage() {
  const content = promptInput.value.trim();
  if (!content || !state.activeConvId) return;
  promptInput.value = "";
  sendBtn.disabled = true;

  const conv = getConv(state.activeConvId);
  const userMsg = {
    id: nextId++,
    role: "user",
    content,
    user_name: userNameEl.value,
  };
  conv.messages.push(userMsg);
  saveConversations();

  renderMessages(conv.messages);

  const loadingEl = document.createElement("div");
  loadingEl.className = "message assistant";
  loadingEl.textContent = "Thinking...";
  messagesEl.appendChild(loadingEl);
  messagesEl.scrollTop = messagesEl.scrollHeight;

  try {
    const ollamaMessages = conv.messages.map((m) => ({
      role: m.role,
      content: m.content,
    }));

    const res = await fetch(`${state.settings.url}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: state.settings.model,
        messages: ollamaMessages,
        stream: false,
      }),
      signal: AbortSignal.timeout(120000),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      throw new Error(`Ollama returned ${res.status}: ${errText}`);
    }

    const data = await res.json();
    const reply = data.message?.content || "[empty response]";

    loadingEl.remove();

    const assistantMsg = {
      id: nextId++,
      role: "assistant",
      content: reply,
    };
    conv.messages.push(assistantMsg);

    if (conv.title === "New Chat" && conv.messages.length >= 2) {
      conv.title = conv.messages[0].content.slice(0, 50);
    }

    saveConversations();
    renderMessages(conv.messages);
    renderConversations();
  } catch (err) {
    loadingEl.textContent = `Error: ${err.message}`;
  } finally {
    sendBtn.disabled = false;
    promptInput.focus();
  }
}

sendBtn.addEventListener("click", sendMessage);
promptInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    sendMessage();
  }
});

function escapeHtml(text) {
  const div = document.createElement("div");
  div.textContent = text;
  return div.innerHTML;
}

// --- Init ---
function init() {
  loadConversations();
  ensureIds();
  if (
    localStorage.getItem("ollama_url") &&
    !localStorage.getItem("chatterbox_conversations")
  ) {
    state.conversations = [];
  }
  if (state.conversations.length > 0) {
    switchConversation(state.conversations[0].id);
  } else {
    createConversation();
  }
  checkConnection();
}

init();

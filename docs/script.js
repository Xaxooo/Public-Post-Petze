"use strict";

const $ = id => document.getElementById(id);
const app = window.Telegram?.WebApp;
const maxBytes = 511;

let messageEdited = false;
let sending = false;

function status(id, text, error = false) {
  const el = $(id);
  el.textContent = text;
  el.hidden = !text;
  el.classList.toggle("error", error);
}

function sendConfig(config, id) {
  if (sending) return;

  if (typeof app?.sendData !== "function" || app.platform === "unknown") {
    status(id, "Bitte über den Telegram-Keyboard-Button öffnen.", true);
    return;
  }

  const body = JSON.stringify(config);

  if (new TextEncoder().encode(body).length > maxBytes) {
    status(id, "Konfiguration zu groß (maximal 511 Byte).", true);
    return;
  }

  sending = true;
  $("saveMessage").disabled = true;
  $("saveAntenna").disabled = true;
  status(id, "Wird an Telegram übergeben …");

  try {
    app.sendData(body);
  } catch (e) {
    status(id, "Senden fehlgeschlagen: " + e.message, true);
    $("saveMessage").disabled = false;
    $("saveAntenna").disabled = false;
    sending = false;
  }
}

$("config").addEventListener("submit", e => e.preventDefault());

$("message").addEventListener("input", () => {
  messageEdited = true;
  status("telegramStatus", "");
});

$("antenna").addEventListener("change", () => {
  status("antennaStatus", "");
});

$("saveMessage").addEventListener("click", () => {
  if (!messageEdited) {
    status("telegramStatus", "Bitte zuerst die Nachricht bearbeiten.", true);
    return;
  }

  sendConfig({
    telegram: {
      telegram_message: $("message").value
    }
  }, "telegramStatus");
});

$("saveAntenna").addEventListener("click", () => {
  const value = $("antenna").value;

  if (value !== "true" && value !== "false") {
    status("antennaStatus", "Bitte eine Antenne auswählen.", true);
    return;
  }

  sendConfig({
    external_antenna: value === "true"
  }, "antennaStatus");
});

if (typeof app?.sendData === "function" && app.platform !== "unknown") {
  app.ready();
} else {
  status("load", "Vorschau: Zum Senden über den Telegram-Keyboard-Button öffnen.");
}

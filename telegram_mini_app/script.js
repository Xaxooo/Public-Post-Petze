"use strict";

const telegramMode =
  new URLSearchParams(location.search).get("mode") === "telegram";

const edited = new Set();

const $ = id => document.getElementById(id);
const fields = [...document.querySelectorAll("fieldset")];
const saved = {};
let ready = false, busy = false;

function lock(value) {
  busy = value;
  fields.forEach(f => f.disabled = value || !ready);
  $("retry").disabled = value;
}

function status(id, text, error = false) {
  const el = $(id);
  el.textContent = text;
  el.hidden = !text;
  el.classList.toggle("error", error);
}

async function request(path, body) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20000);

  try {
    const res = await fetch(path, {
      method: body === undefined ? "GET" : "POST",
      ...(body === undefined ? {} : {
        headers: {"Content-Type": "application/json"}, body
      }),
      cache: "no-store",
      signal: controller.signal
    });

    const text = await res.text();

    if (!res.ok) throw Error("HTTP " + res.status);

    return text;
  } finally {
    clearTimeout(timeout);
  }
}

async function load() {
  if (telegramMode) {
    ready = true;
    lock(false);

    $("retry").hidden = true;
    $("rssi").disabled = true;
    $("antenna").indeterminate = true;

    ["ssid", "password", "token", "chat", "wifi"].forEach(id => {
      $(id).disabled = true;
    });

    status("load", "Telegram-Konfigurationsmodus");
    return;
  }

  lock(true);
  status("load", "Konfiguration wird geladen …");
  $("retry").hidden = true;

  try {
    const c = JSON.parse(await request("/api/config"));

    if (typeof c.wifi_ssid !== "string" ||
        typeof c.telegram_message !== "string" ||
        typeof c.external_antenna !== "boolean") {
      throw Error("Ungültige Konfiguration");
    }

    $("ssid").value = saved.ssid = c.wifi_ssid;
    $("message").value = saved.message = c.telegram_message;
    $("antenna").checked = saved.antenna = c.external_antenna;

    ready = true;
    status("load", "");
  } catch (e) {
    status("load", "Laden fehlgeschlagen: " + e.message, true);
    $("retry").hidden = false;
  } finally {
    lock(false);
  }
}

// Only changed values are sent.
// Blank write-only fields stay unchanged.
const groups = {
  wifi: [
    ["ssid", "ssid", "wifi_ssid"],
    ["password", "wifi_passwd", "wifi_passwd", true]
  ],
  telegram: [
    ["token", "telegram_token", "tel_token", true],
    ["chat", "telegram_chat_id", "tel_chat_id", true],
    ["message", "telegram_message", "message"]
  ],
  antenna: [
    ["antenna", "external_antenna", "useExtAnt"]
  ]
};

const bytes = s => new TextEncoder().encode(s).length;

const encode = (group, data) =>
  JSON.stringify(group === "antenna" ? data : {[group]: data});

async function save(group) {
  if (busy || !ready) return;

  const id = group + "Status";

  const changes = groups[group].map(([input, key, ack, secret]) => {
    const el = $(input);

    return {
      input,
      key,
      ack,
      secret,
      value: el.type === "checkbox" ? el.checked : el.value
    };
  }).filter(c => telegramMode
    ? !$(c.input).disabled && edited.has(c.input)
    : c.secret
      ? c.value !== ""
      : c.value !== saved[c.input]);

  if (!changes.length) {
    status(id, "Keine Änderungen.");
    return;
  }

  // The HTTP handler accepts at most 511 bytes.
  const bodyFor = items => encode(group,
    Object.fromEntries(items.map(c => [c.key, c.value])));

  if (changes.some(c => bytes(bodyFor([c])) > 511)) {
    status(id, "Ein Wert ist zu lang für die HTTP-API.", true);
    return;
  }

  if (telegramMode) {
    try {
      const body = bodyFor(changes);

      if (bytes(body) > 511) {
        throw Error("Konfiguration zu groß.");
      }

      Telegram.WebApp.sendData(body);
    } catch (e) {
      status(id, e.message, true);
    }

    return;
  }

  const batches = bytes(bodyFor(changes)) <= 511
    ? [changes]
    : changes.map(c => [c]);

  lock(true);
  status(id, "Wird gespeichert …");

  if (group === "wifi") $("signal").hidden = true;

  try {
    for (const batch of batches) {
      const ack = (await request("/config", bodyFor(batch)))
        .trim().split(",");

      for (const c of batch) {
        if (!ack.includes(c.ack)) {
          throw Error("Antwort unvollständig");
        }

        if (c.secret) $(c.input).value = "";
        else saved[c.input] = c.value;
      }
    }

    status(id, "Gespeichert.");
  } catch (e) {
    status(id, "Speichern nicht vollständig: " + e.message, true);
  } finally {
    lock(false);
  }
}

async function checkSignal() {
  if (busy || !ready) return;

  $("signal").hidden = true;

  if ($("ssid").value !== saved.ssid ||
      $("password").value !== "") {
    status("wifiStatus", "Bitte WLAN-Daten zuerst speichern.", true);
    return;
  }

  lock(true);
  status("wifiStatus", "Verbinde mit gespeichertem WLAN …");

  try {
    await request("/wifi/connect", "{}");
    const c = JSON.parse(await request("/api/status"));

    if (c.wifi_connected !== true) {
      status("wifiStatus", "Keine WLAN-Verbindung.", true);
      return;
    }

    status("wifiStatus", "WLAN verbunden.");

    if (typeof c.rssi === "number" && Number.isFinite(c.rssi)) {
      $("dbm").textContent = c.rssi + " dBm";

      $("quality").textContent =
        c.rssi >= -65 ? "Gut" :
        c.rssi >= -80 ? "Mittel" : "Schwach";

      $("meter").value = c.rssi;
      $("signal").hidden = false;
    }
  } catch (e) {
    status("wifiStatus", "Signalprüfung fehlgeschlagen: " + e.message, true);
  } finally {
    lock(false);
  }
}

$("config").addEventListener("submit", e => e.preventDefault());

document.querySelectorAll("[data-save]").forEach(b =>
  b.addEventListener("click", () => save(b.dataset.save)));

$("rssi").addEventListener("click", checkSignal);
$("retry").addEventListener("click", load);

if (telegramMode) {
  document.querySelectorAll("input, textarea, select")
    .forEach(el => {
      el.addEventListener("input", () => edited.add(el.id));
    });
}

load();

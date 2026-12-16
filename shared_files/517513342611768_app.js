document.addEventListener("DOMContentLoaded", function () {
  const btn = document.getElementById("btn-test");
  const status = document.getElementById("status");

  if (!btn || !status) return;

  btn.addEventListener("click", function () {
    let bridgeInfo = "Мост TemplatesHub не подключён (открыто вне WebView)";

    if (window.TemplatesHub && typeof window.TemplatesHub.getDeviceAndUserInfo === "function") {
      try {
        const raw = window.TemplatesHub.getDeviceAndUserInfo();
        const parsed = JSON.parse(raw);
        bridgeInfo =
          "Мост активен! Пользователь: " +
          (parsed.userName || "без имени") +
          ", версия: " +
          (parsed.appVersion || "?") +
          ", SDK: " +
          (parsed.sdkInt || "?");
      } catch (e) {
        bridgeInfo = "Мост ответил, но разбор JSON не удался: " + e.message;
      }
    }

    status.textContent = "JS работает корректно.\n" + bridgeInfo;

    if (window.TemplatesHub && typeof window.TemplatesHub.showToast === "function") {
      window.TemplatesHub.showToast("Скрипт app.js сработал!");
    }
  });
});
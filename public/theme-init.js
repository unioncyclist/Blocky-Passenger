/* Runs before first paint. Keeps the personal site's wu-theme preference. */
(function () {
  var root = document.documentElement;
  root.classList.add("js");
  var stored = null;
  var language = null;
  try {
    stored = localStorage.getItem("wu-theme");
    language = localStorage.getItem("bp-lang");
  } catch (error) {
    stored = null;
    language = null;
  }
  var dark = stored
    ? stored === "dark"
    : window.matchMedia("(prefers-color-scheme: dark)").matches;
  root.dataset.theme = dark ? "dark" : "light";
  root.style.colorScheme = dark ? "dark" : "light";
  if (language !== "zh" && language !== "en") {
    language = (navigator.language || "").toLowerCase().indexOf("zh") === 0 ? "zh" : "en";
  }
  root.lang = language === "zh" ? "zh-CN" : "en";
})();

// Theme toggle and the copy button. Everything else on the page works without JavaScript.

const root = document.documentElement;
const toggle = document.querySelector(".theme");

function showTheme(theme) {
  root.dataset.theme = theme;
  const next = theme === "dark" ? "light" : "dark";
  toggle.setAttribute("aria-label", `Switch to ${next} theme`);
  toggle.querySelector(".theme-label").textContent = next === "light" ? "Light" : "Dark";
}

showTheme(root.dataset.theme === "light" ? "light" : "dark");
toggle.addEventListener("click", () => {
  const theme = root.dataset.theme === "dark" ? "light" : "dark";
  showTheme(theme);
  try {
    localStorage.setItem("theme", theme);
  } catch {
    // Private windows may refuse storage; the theme still changes for this visit.
  }
});

const status = document.getElementById("copy-status");
for (const button of document.querySelectorAll("[data-copy]")) {
  button.addEventListener("click", async () => {
    const text = document.getElementById(button.dataset.copy)?.textContent ?? "";
    try {
      await navigator.clipboard.writeText(text);
      button.textContent = "Copied";
      status.textContent = "Copied to the clipboard.";
    } catch {
      button.textContent = "Select and copy";
      status.textContent = "Could not copy. Select the text and copy it instead.";
    }
    setTimeout(() => {
      button.textContent = "Copy";
    }, 2000);
  });
}

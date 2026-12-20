(function () {
  const hasObserver = "IntersectionObserver" in window;

  // Sticky call to action: shown once the hero is out of view, and hidden again
  // near the closing call to action so it never covers the end of the page.
  const bar = document.getElementById("sticky");
  const hero = document.getElementById("hero");
  const end = document.getElementById("close");
  if (bar && hero && hasObserver) {
    const inView = new Map();
    let dismissed = false;
    const sync = () => {
      const open = !dismissed && inView.get(hero) === false && !inView.get(end);
      bar.setAttribute("data-open", open ? "true" : "false");
      bar.inert = !open;
    };
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) inView.set(entry.target, entry.isIntersecting);
        sync();
      },
      { threshold: 0.15 }
    );
    bar.inert = true;
    bar.hidden = false;
    io.observe(hero);
    if (end) io.observe(end);
    const close = document.getElementById("sticky-close");
    if (close) {
      close.addEventListener("click", () => {
        dismissed = true;
        sync();
        io.disconnect();
      });
    }
  }

  // Mark the section being read in the top navigation.
  const links = new Map();
  for (const a of document.querySelectorAll('.nav-links a[href^="#"]')) {
    const section = document.getElementById(a.getAttribute("href").slice(1));
    if (section) links.set(section, a);
  }
  if (links.size && hasObserver) {
    const spy = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const link = links.get(entry.target);
          if (!entry.isIntersecting) {
            link.removeAttribute("aria-current");
            continue;
          }
          for (const a of links.values()) a.removeAttribute("aria-current");
          link.setAttribute("aria-current", "true");
        }
      },
      { rootMargin: "-40% 0px -55% 0px" }
    );
    for (const section of links.keys()) spy.observe(section);
  }

  const copyBtn = document.getElementById("copy-setup");
  const setup = document.getElementById("setup-block");
  const status = document.getElementById("copy-status");
  if (copyBtn && setup) {
    let copyTimer = 0;
    copyBtn.addEventListener("click", async () => {
      const text = (setup.textContent || "").replace(/^\s+|\s+$/g, "");
      let ok = false;
      try {
        await navigator.clipboard.writeText(text);
        ok = true;
      } catch {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.setAttribute("readonly", "");
        ta.style.position = "fixed";
        ta.style.left = "-9999px";
        document.body.appendChild(ta);
        ta.select();
        try {
          ok = document.execCommand("copy");
        } catch {
          ok = false;
        }
        ta.remove();
        copyBtn.focus();
      }
      const label = ok ? "Copied" : "Copy failed";
      copyBtn.dataset.state = ok ? "copied" : "failed";
      copyBtn.textContent = label;
      if (status) status.textContent = ok ? "Setup commands copied." : "Copy failed. Select the commands and copy them by hand.";
      window.clearTimeout(copyTimer);
      copyTimer = window.setTimeout(() => {
        copyBtn.dataset.state = "";
        copyBtn.textContent = "Copy";
        if (status) status.textContent = "";
      }, 1600);
    });
  }
})();

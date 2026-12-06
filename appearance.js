// Shift Balance v1.1
// 背景画像・外観設定

(() => {

  const defaults = {
    shade: 35,
    zoom: 100,
    x: 50,
    y: 50,
    fit: "cover"
  };

  let prefs = { ...defaults };
  let url = "";
  let generation = 0;

  const key = "shift-balance-appearance-v1";

  try {
    prefs = {
      ...defaults,
      ...JSON.parse(localStorage.getItem(key) || "{}")
    };
  } catch (e) {
    console.warn(e);
  }

  const controls = {
    shade: "bgShade",
    zoom: "bgZoom",
    x: "bgX",
    y: "bgY",
    fit: "bgFit"
  };

  function render() {

    for (const [k, id] of Object.entries(controls)) {

      $(id).value = prefs[k];

      prefs[k] = k === "fit"
        ? $(id).value
        : Number($(id).value);

      if ($(id + "Value")) {
        $(id + "Value").textContent = prefs[k] + "%";
      }

    }

    const root = document.documentElement.style;

    root.setProperty(
      "--bg-image",
      url ? `url("${url}")` : "none"
    );

    root.setProperty(
      "--bg-shade",
      prefs.shade / 100
    );

    root.setProperty(
      "--bg-zoom",
      prefs.zoom / 100
    );

    root.setProperty(
      "--bg-x",
      prefs.x + "%"
    );

    root.setProperty(
      "--bg-y",
      prefs.y + "%"
    );

    root.setProperty(
      "--bg-fit",
      prefs.fit || "cover"
    );

    document.body.classList.toggle(
      "custom-bg",
      !!url
    );

  }

  function persist() {

    try {
      localStorage.setItem(
        key,
        JSON.stringify(prefs)
      );
    } catch (e) {
      toast("外観設定を保存できませんでした");
    }

  }

  function openDB() {

    return new Promise((resolve, reject) => {

      const r = indexedDB.open(
        "shift-balance-wallpaper",
        1
      );

      r.onupgradeneeded = () => {
        r.result.createObjectStore("images");
      };

      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);

    });

  }

  async function imageStore(action, blob) {

    const d = await openDB();

    try {

      return await new Promise((resolve, reject) => {

        const t = d.transaction(
          "images",
          action === "get"
            ? "readonly"
            : "readwrite"
        );

        const s = t.objectStore("images");

        const r = action === "get"
          ? s.get("background")
          : action === "put"
            ? s.put(blob, "background")
            : s.delete("background");

        t.oncomplete = () => resolve(r.result);
        t.onerror = () => reject(t.error);
        t.onabort = () => reject(t.error);

      });

    } finally {
      d.close();
    }

  }

  function showImage(blob) {

    if (url) {
      URL.revokeObjectURL(url);
    }

    url = blob
      ? URL.createObjectURL(blob)
      : "";

    render();

  }

  for (const [k, id] of Object.entries(controls)) {

    $(id).addEventListener("input", () => {

      prefs[k] = k === "fit"
        ? $(id).value
        : Number($(id).value);

      render();
      persist();

    });

  }

  $("appearanceBtn").onclick = () => {
    $("appearanceDialog").showModal();
  };

  $("bgFile").onchange = async () => {

    const f = $("bgFile").files[0];

    if (!f) return;

    const g = ++generation;

    $("bgFile").disabled = true;
    $("bgReset").disabled = true;

    try {

      if (f.size > 25 * 1024 * 1024) {
        throw Error("size");
      }

      const test = URL.createObjectURL(f);

      try {

        const img = new Image();
        img.src = test;

        await img.decode();

      } finally {
        URL.revokeObjectURL(test);
      }

      await imageStore("put", f);

      if (g === generation) {
        showImage(f);
      }

      toast("背景画像を保存しました");

    } catch (e) {

      toast(
        "画像を読み込めませんでした（25MB以下の対応画像を選択）"
      );

    } finally {

      $("bgFile").value = "";
      $("bgFile").disabled = false;
      $("bgReset").disabled = false;

    }

  };

  $("bgReset").onclick = async () => {

    ++generation;

    try {

      await imageStore("delete");

      prefs = { ...defaults };

      showImage(null);
      persist();

    } catch (e) {

      toast("背景を削除できませんでした");

    }

  };

  const g = generation;

  imageStore("get")
    .then(b => {

      if (g === generation) {
        showImage(b);
      }

    })
    .catch(() => {
      toast("背景画像の保存領域を利用できません");
    });

  render();

  function menu(open) {

    document.body.classList.toggle(
      "menu-open",
      open
    );

    $("menuOverlay").hidden = !open;

    $("menuToggle").setAttribute(
      "aria-expanded",
      String(open)
    );

  }

  $("menuToggle").onclick = () => {

    menu(
      !document.body.classList.contains("menu-open")
    );

  };

  $("menuOverlay").onclick = () => {
    menu(false);
  };

  document.querySelectorAll(".nav").forEach(b => {

    b.addEventListener("click", () => {
      menu(false);
    });

  });

  document.addEventListener("keydown", e => {

    if (e.key === "Escape") {
      menu(false);
    }

  });

})();

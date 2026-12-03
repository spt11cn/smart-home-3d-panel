/* HA 侧边栏面板组件：把 3D 户型页放进 iframe，保留 HA 顶栏与侧边栏。
   放到 /config/www/smart-home/panel3d.js，由 configuration.yaml 的 panel_custom 引用。 */
class SmartHome3DPanel extends HTMLElement {
  connectedCallback() {
    if (this._done) return;
    this._done = true;
    this.style.cssText = "display:block;width:100%;";

    const f = document.createElement("iframe");
    // 每次打开带时间戳，绕开 HA 对 /local 的长期缓存，换文件即时生效
    f.src = "/local/smart-home/plan3d.html?_t=" + Date.now();
    f.title = "智能家居 3D 户型";
    f.setAttribute("style", "display:block;width:100%;border:0;background:#0d1626;");
    this.appendChild(f);
    this._frame = f;

    // 撑满 HA 内容区：优先用宿主高度，量不到时用视口减顶栏
    const resize = () => {
      const hv = getComputedStyle(this).getPropertyValue("--header-height");
      const hh = parseFloat(hv) || 64;
      let h = Math.max(320, window.innerHeight - hh);
      const ph = this.parentElement ? this.parentElement.clientHeight : 0;
      if (ph > 200 && ph < window.innerHeight) h = ph;
      this.style.height = h + "px";
      f.style.height = h + "px";
    };
    this._resize = resize;
    requestAnimationFrame(resize);
    setTimeout(resize, 150);
    setTimeout(resize, 600);
    window.addEventListener("resize", resize);
  }
  disconnectedCallback() {
    if (this._resize) window.removeEventListener("resize", this._resize);
  }
}
if (!customElements.get("smart-home-3d")) {
  customElements.define("smart-home-3d", SmartHome3DPanel);
}

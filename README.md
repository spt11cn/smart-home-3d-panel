# 智能家居 3D 户型面板

> Home Assistant 侧边栏面板 · 纯前端 · 免附加组件 · 约 400 KB

一套纯前端的智能家居面板：2D/3D 户型、房间与墙体编辑、门（木门 / 铝塑门 / 门洞）、窗（普通 / 落地）、
家具（床、沙发、榻榻米、橱柜、燃气灶…）、吸顶灯 / 浴霸 / 中央空调 / 吸油烟机、徽章（温湿度等）、
灯光联动、HA 实时推送、导出导入。

**不需要装附加组件，不需要改后端，不写数据库。** 所有文件就是 4 个静态文件 + 一组图标。

**下载**：[最新 Release 的 zip](https://github.com/spt11cn/smart-home-3d-panel/releases/latest)　｜　**clone**：
```bash
git clone https://github.com/spt11cn/smart-home-3d-panel.git
```

---

## 一、包里有什么

```
www/smart-home/           → 整目录拷到目标 HA 的 /config/www/smart-home
  plan3d.html             页面本体（入口）
  plan3d.js               逻辑（户型/3D/设备/编辑）
  plan3d.css              样式
  panel3d.js              侧边栏组件（把页面装进 HA 内容区）
  devices/*.png           设备产品小图（13 张）
panel_custom.yaml         要粘到 configuration.yaml 的配置段
install.sh                在目标 HA 上跑的一键脚本（可选）
README.md                 本文件
```

磁盘合计约 **400 KB**。

---

## 二、安装（三步）

### 第 1 步：把文件放到目标 HA

任选一种：

**A. Samba / 网络共享（最直观）**
1. HA 里装并启动 `Samba share` 附加组件；
2. 资源管理器打开 `\\<新HA的IP>\config`；
3. 进 `www`，没有就新建 `smart-home` 文件夹；
4. 把安装包里 `www/smart-home` **里面的内容**全部拷进去；
5. 最终路径应形如 `\\<IP>\config\www\smart-home\plan3d.html`。

**B. SSH / scp（Windows 自带 OpenSSH 即可）**
```bash
scp -r www/smart-home root@<新HA的IP>:/config/www/
```

**C. 已经开了 Advanced SSH & Web Terminal**
把包拷到 HA 任意目录，然后 `sh install.sh /那个目录/smart-home`，脚本会帮你做第 1～3 步。

**D. 直接从本仓库拉取（HA 已装 SSH 附加组件，最省事）**
```bash
cd /tmp && git clone https://github.com/spt11cn/smart-home-3d-panel.git sh3d \
  && sh sh3d/install.sh sh3d/www/smart-home
```

> 路径必须是 `/config/www/smart-home/`，页面里的图标用的是相对路径 `devices/xxx.png`，目录名别改。

### 第 2 步：注册侧边栏

打开 `/config/configuration.yaml`，把下面这段贴到**文件末尾**（`panel_custom:` 要顶格，前面不能有空格）：

```yaml
panel_custom:
  - name: smart-home-3d
    sidebar_title: 智能家居
    sidebar_icon: mdi:home-automation
    url_path: smart-home-3d
    module_url: /local/smart-home/panel3d.js
    embed_iframe: false
    trust_external: false
    require_admin: false
```

- 如果文件里**已经有** `panel_custom:`，就不要重复写这一行，只把 `- name: smart-home-3d` 起的 8 行接到已有列表下面（缩进保持一致）。
- 想改侧边栏名字就改 `sidebar_title`，想换图标改 `sidebar_icon`（任意 `mdi:` 图标）。

### 第 3 步：检查并重启

开发者工具 → YAML → **检查配置** → 通过后 **重启 Home Assistant**。
重启完侧边栏出现「智能家居」，点进去就是面板。

---

## 三、把旧房子的户型搬过来

户型和设备位置存在**浏览器本地**（localStorage），不在 HA 里，所以换机器要手动搬一次：

1. **旧机器**：打开面板 → 右上角铅笔进编辑 → 导出项目 → 得到 `我的家.plan3d.json`；
2. **新机器**：打开面板 → 编辑 → 导入 → 选这个 json；
3. 完成，房间、墙、门窗、家具、灯、徽章位置全都一样。

> 页面会自动保存到当前浏览器，换浏览器 / 清缓存会丢，重要布局请留一份 json 备份。

## 四、绑定实体（新 HA 的实体 ID 通常不同）

进编辑模式 → 点任意设备 → 右侧「绑定 HA 实体」→ 下拉框可以直接输入名称过滤 → 选中即可。
设备卡片上显示 `-` 就是还没绑定或实体不存在，重新绑一次就好。

徽章同理：点徽章 → 选实体 → 显示实时数值。

## 五、手机上用（Home Assistant App / 手机浏览器）

同一套文件，不用另装。手指操作和鼠标是分开适配过的：

| 想做什么 | 手机上的操作 |
|---|---|
| 转视角 | 单指在户型上拖动 |
| 放大缩小 | 双指捏合（桌面端仍可用滚轮） |
| 开关设备 | 点设备图案 |
| 挪设备位置 | 长按住设备直接拖（位移超过 4px 才算拖，轻点仍是开关） |
| 挪徽章 | 按住徽章卡片拖到任意位置，松手记住 |
| 编辑户型 | 右上角铅笔 → 底部工具条可左右滑动 → 点房间选中 → 画布上拖顶点 |
| 删顶点 / 加点 | 在顶点上双击（手机是双击，不是双击鼠标） |

窄屏下会把徽章行挪到按钮下方、工具条收成单行横向滚动、属性面板改成底部抽屉，不会盖住画布。
刘海屏和底部手势条已按 `safe-area-inset` 让位。

## 六、常见问题

| 现象 | 原因 / 处理 |
|---|---|
| 侧边栏没有「智能家居」 | 配置没重启；或 `configuration.yaml` 缩进错了（`panel_custom:` 顶格）；看 设置→系统→日志 |
| 点进去白屏 | 文件路径不是 `/config/www/smart-home/`；或 `plan3d.html` 没拷进去。浏览器 F12 看 404 |
| 一直显示“未连接” | 面板读的是 HA 前端的登录态（`localStorage.hassTokens`），只要先在同一个地址登录 HA 就会自动连上；换了端口/域名后要重新登录一次 |
| 卡片数值全是 `-` | 实体 ID 和新 HA 不一致，按第四节重新绑定 |
| 想直接用浏览器打开 `/local/smart-home/plan3d.html` | 需要令牌：`...plan3d.html?token=<长效访问令牌>`（HA 个人资料 → 安全 → 创建令牌） |
| 改了文件没生效 | 面板每次打开都会带时间戳，正常会立刻生效；还不行就 Ctrl+F5 强刷 |
| 反代 / HTTPS / 换端口 | 不用改任何配置，页面里全是相对路径；**但换端口或域名等于换了一个浏览器存储空间**，之前存的户型读不到，用「导出/导入」搬一次即可 |

## 七、资源占用（实测）

- 磁盘：约 400 KB；
- HA 侧：0 个常驻进程、0 个附加组件、不写数据库；打开页面只是发几个静态文件；
- 实时同步：1 条 WebSocket，空闲时 2～4 条消息/分钟；
- 浏览器侧：首屏约 377 KB、JS 堆 1.8 MB、空闲 CPU 0.2%。

## 八、更新 / 卸载

- **更新**：用新包的 `plan3d.html / plan3d.js / plan3d.css` 覆盖同名文件即可，配置和布局都不用动（布局在浏览器里）。
- **卸载**：删掉 `/config/www/smart-home/` 目录，并把 `configuration.yaml` 里那段 `panel_custom` 删掉（若 `panel_custom:` 下还有别的项，只删 `- name: smart-home-3d` 那 8 行），重启。

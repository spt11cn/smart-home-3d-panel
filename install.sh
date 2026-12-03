#!/bin/sh
# 智能家居 3D 户型面板 —— 在目标 HA 上执行的安装脚本
# 适用：Home Assistant OS / Supervised（在 Advanced SSH & Web Terminal 里以 root 运行）
#
# 用法：把安装包里的 www/smart-home 目录先放到 /config/www/smart-home，
#       再执行： sh install.sh
#       （如果文件在别处： sh install.sh /path/to/smart-home）
set -e

SRC="${1:-/config/www/smart-home}"
CFG="/config/configuration.yaml"
DST="/config/www/smart-home"
STAMP=$(date +%Y%m%d-%H%M%S)

echo "==> 1/5 检查文件"
for f in plan3d.html plan3d.js plan3d.css panel3d.js; do
  if [ ! -f "$SRC/$f" ]; then
    echo "!! 找不到 $SRC/$f"
    echo "   请先把安装包里的 www/smart-home 整个目录拷到 /config/www/smart-home"
    exit 1
  fi
done
if [ ! -d "$SRC/devices" ]; then echo "!! 缺少 devices 图标目录"; exit 1; fi

echo "==> 2/5 归位到 $DST"
if [ "$SRC" != "$DST" ]; then
  mkdir -p "$DST"
  cp -rf "$SRC/." "$DST/"
fi
chmod -R a+r "$DST"
chmod 644 "$DST"/*.html "$DST"/*.js "$DST"/*.css 2>/dev/null || true
chmod 644 "$DST"/devices/*.png 2>/dev/null || true
echo "    $(du -sh "$DST" | cut -f1) 已就位"

echo "==> 3/5 注册侧边栏（configuration.yaml）"
if grep -q "smart-home-3d" "$CFG" 2>/dev/null; then
  echo "    已经注册过，跳过"
else
  cp "$CFG" "$CFG.bak-$STAMP"
  echo "    已备份 -> $CFG.bak-$STAMP"
  cat > /tmp/_sm3d_item.txt <<'ITEM'
  - name: smart-home-3d
    sidebar_title: 智能家居
    sidebar_icon: mdi:home-automation
    url_path: smart-home-3d
    module_url: /local/smart-home/panel3d.js
    embed_iframe: false
    trust_external: false
    require_admin: false
ITEM
  if grep -qE "^panel_custom:" "$CFG"; then
    # 已有 panel_custom:，把列表项插到它下面
    awk '{print} /^panel_custom:[[:space:]]*$/ && !d {while((getline l < "/tmp/_sm3d_item.txt")>0) print l; d=1}' \
      "$CFG" > /tmp/_sm3d_cfg.new
    echo "    已并入现有 panel_custom:"
  else
    cat "$CFG" > /tmp/_sm3d_cfg.new
    echo '' >> /tmp/_sm3d_cfg.new
    echo '# 智能家居 3D 户型面板' >> /tmp/_sm3d_cfg.new
    echo 'panel_custom:' >> /tmp/_sm3d_cfg.new
    cat /tmp/_sm3d_item.txt >> /tmp/_sm3d_cfg.new
    echo "    已追加 panel_custom: 配置块"
  fi
  cat /tmp/_sm3d_cfg.new > "$CFG"
  rm -f /tmp/_sm3d_cfg.new /tmp/_sm3d_item.txt
fi

echo "==> 4/5 校验配置"
if command -v ha >/dev/null 2>&1 && ha core check >/tmp/_sm3d_check.log 2>&1; then
  echo "    配置检查通过"
elif [ -s /tmp/_sm3d_check.log ]; then
  echo "    !! 自动检查没跑通（可能需要 supervisor 权限）："
  tail -3 /tmp/_sm3d_check.log | sed 's/^/       /'
  echo "    请到 开发者工具 → YAML → 检查配置 手动确认"
else
  echo "    跳过（当前环境没有 ha 命令），请手动检查配置"
fi

echo "==> 5/5 重启 Home Assistant"
if command -v ha >/dev/null 2>&1 && ha core restart >/dev/null 2>&1; then
  echo "    已触发重启，等 30 秒左右刷新页面"
else
  echo "    请在 设置 → 系统 → 右上角电源 → 重启 Home Assistant"
fi

cat <<'TIP'

完成。侧边栏会出现「智能家居」。
首次进入是内置示例户型；要搬家就在编辑模式里「导入」.plan3d.json
（旧机器上先「导出项目」，把 json 带到新机器）
TIP

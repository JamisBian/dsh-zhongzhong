#!/usr/bin/env bash
# tpm-fido 安装脚本
# 作用：安装 tpm-fido 到 /usr/local/bin，并让你的普通用户有权限访问
#      /dev/tpmrm0（TPM）和 /dev/uhid（伪装成 USB HID 设备的出口）。
#
# 用法：
#   sudo bash install.sh            # 安装并配置
#   sudo bash install.sh --no-autostart
set -euo pipefail

GROUP="tss"
BIN="/usr/local/bin/tpm-fido"
RULE="/etc/udev/rules.d/99-tpm-fido.rules"
AUTOSTART=1

for a in "$@"; do
  case "$a" in
    --no-autostart) AUTOSTART=0 ;;
    -h|--help) sed -n '2,10p' "$0"; exit 0 ;;
    *) echo "未知参数: $a" >&2; exit 2 ;;
  esac
done

say() { printf '\n\033[1;34m==> %s\033[0m\n' "$*"; }
die() { printf '\033[1;31m[x] %s\033[0m\n' "$*" >&2; exit 1; }

[[ $EUID -eq 0 ]] || die "请用 sudo 运行：sudo bash install.sh"
TARGET_USER="${SUDO_USER:-}"
[[ -n "$TARGET_USER" && "$TARGET_USER" != "root" ]] || \
  die "请不要用 root 直接运行（sudo -i 之后跑会拿不到用户）。请用：sudo bash install.sh"

SRC_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
[[ -x "$SRC_DIR/tpm-fido" ]] || die "找不到 $SRC_DIR/tpm-fido（请和本脚本放在同一目录）"

TARGET_HOME="$(getent passwd "$TARGET_USER" | cut -d: -f6)"

# ---------------------------------------------------------------- 1. 设备
say "检查 TPM 与 uhid"

if [[ ! -e /dev/tpmrm0 ]]; then
  modprobe tpm_tis 2>/dev/null || modprobe tpm_crb 2>/dev/null || true
  sleep 1
fi
if [[ ! -e /dev/tpmrm0 ]]; then
  echo "内核有 TPM 设备：$(ls /sys/class/tpm/ 2>/dev/null || echo 无)"
  die "找不到 /dev/tpmrm0。请在 BIOS 里开启 Intel PTT / AMD fTPM（PTT=Platform Trust Technology），保存重启后再运行本脚本。"
fi

if [[ ! -e /dev/uhid ]]; then
  modprobe uhid 2>/dev/null || true
  sleep 1
fi
[[ -e /dev/uhid ]] || die "找不到 /dev/uhid —— 当前内核缺少 CONFIG_UHID，这个方案在你的内核上用不了。"

echo "  TPM : $(ls -l /dev/tpmrm0)"
echo "  uhid: $(ls -l /dev/uhid)"

# ---------------------------------------------------------------- 2. 二进制
say "安装可执行文件"
install -m 0755 -o root -g root "$SRC_DIR/tpm-fido" "$BIN"
echo "  $($BIN -h 2>&1 | head -1 || true)"
echo "  -> $BIN"

# ---------------------------------------------------------------- 3. 权限
say "配置用户组 $GROUP"
getent group "$GROUP" >/dev/null || groupadd --system "$GROUP"
usermod -aG "$GROUP" "$TARGET_USER"
echo "  $TARGET_USER 已加入 $GROUP"

say "写入 udev 规则 $RULE"
cat > "$RULE" <<'EOF'
# tpm-fido: 让桌面会话用户能读写 uhid 设备
KERNEL=="uhid", SUBSYSTEM=="misc", GROUP="tss", MODE="0660"
# tpm-fido 通过 uhid 造出来的 FIDO 设备会以 hidraw* 出现，Chrome 要读它。
# TAG+="uaccess" 只把权限授予当前活动会话的登录用户（systemd-logind）。
SUBSYSTEM=="hidraw", TAG+="uaccess"
EOF
echo "  ok"

say "开机自动加载 uhid"
echo uhid > /etc/modules-load.d/uhid.conf

say "刷新 udev 规则"
udevadm control --reload-rules
udevadm trigger --name-match=uhid --action=change 2>/dev/null || true
udevadm trigger --name-match=tpmrm0 --action=change 2>/dev/null || true
sleep 1
echo "  $(ls -l /dev/uhid 2>/dev/null || echo '/dev/uhid 仍未生成（重启后应出现）')"

# ---------------------------------------------------------------- 4. 自启动
if [[ "$AUTOSTART" == "1" && -n "$TARGET_HOME" && -d "$TARGET_HOME" ]]; then
  say "为 $TARGET_USER 添加登录自启动"
  install -d -m 0755 -o "$TARGET_USER" -g "$(id -gn "$TARGET_USER")" "$TARGET_HOME/.config/autostart"
  cat > "$TARGET_HOME/.config/autostart/tpm-fido.desktop" <<'EOF'
[Desktop Entry]
Type=Application
Name=TPM-FIDO
Comment=TPM-backed FIDO security key
Exec=/usr/local/bin/tpm-fido
Terminal=false
NoDisplay=true
X-GNOME-Autostart-enabled=true
EOF
  chown "$TARGET_USER":"$(id -gn "$TARGET_USER")" "$TARGET_HOME/.config/autostart/tpm-fido.desktop"
  echo "  -> $TARGET_HOME/.config/autostart/tpm-fido.desktop"
fi

# ---------------------------------------------------------------- 5. 收尾
cat <<EOF

$(printf '\033[1;32m安装完成。\033[0m') 还需要你手动做两步：

1) 让组权限生效（二选一）：
     注销重新登录   ← 推荐（之后 Chrome 也一起生效）
   或只给当前终端临时加组：
     newgrp $GROUP

2) 在前台启动它（保持终端开着，或改用自启动）：
     tpm-fido

   正常会看到类似输出：
     got VersionCmd              ← 说明 Chrome 已经把它当安全密钥看见了
     got RegisterCmd site=npmjs.com

3) 然后回 Chrome 走 npm 的 Add security key，会弹一个
   "TPM-FIDO / FIDO Confirm Register" 的确认框，点 OK 即可。

排错：先跑 \`sudo apt install pinentry-gnome3 tpm2-tools\`，
     并确认 \`ls -l /dev/uhid /dev/tpmrm0\` 对 $TARGET_USER 可读写。
EOF

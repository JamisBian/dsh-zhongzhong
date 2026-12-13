#!/usr/bin/env bash
# 卸载 tpm-fido：删除二进制、udev 规则、自启动项，并把用户移出 tss 组。
# 用法：sudo bash uninstall.sh
set -euo pipefail

RULE="/etc/udev/rules.d/99-tpm-fido.rules"
BIN="/usr/local/bin/tpm-fido"
TARGET_USER="${SUDO_USER:-}"

[[ $EUID -eq 0 ]] || { echo "请用 sudo 运行：sudo bash uninstall.sh" >&2; exit 1; }

command -v tpm-fido >/dev/null 2>&1 && pkill -x tpm-fido 2>/dev/null || true

rm -f "$BIN" "$RULE" /etc/modules-load.d/uhid.conf
udevadm control --reload-rules 2>/dev/null || true

if [[ -n "$TARGET_USER" && "$TARGET_USER" != "root" ]]; then
  HOME_DIR="$(getent passwd "$TARGET_USER" | cut -d: -f6)"
  rm -f "$HOME_DIR/.config/autostart/tpm-fido.desktop"
  gpasswd -d "$TARGET_USER" tss 2>/dev/null || true
  echo "$TARGET_USER 已移出 tss 组（重新登录后生效）"
fi

echo "已卸载。注意：TPM 里已经生成的密钥不会自动删除，"
echo "如需清理请在 npm 侧删除该安全密钥。"

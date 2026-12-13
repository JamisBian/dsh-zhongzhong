# tpm-fido：用 TPM 冒充一个硬件安全密钥

给你的 Deepin/Linux 机器加一个"软件 U2F 令牌"：Chrome 会把它当成插着的 USB 安全密钥，
实际私钥由主板 TPM 2.0 保护。用来给 npm 之类的站点加 security key。

- 上游：<https://github.com/psanford/tpm-fido>（MIT）
- 本目录里的 `tpm-fido` 是从上游 `main`（2024-05-11）用 Go 1.22.12 静态编译的 x86-64 二进制
- `src/` 是同一份源码，方便你自己重新编译：`cd src && GOCACHE=/tmp/gc go build -o ../tpm-fido .`

## 先说清楚它是什么、不是什么

| | 实际情况 |
|---|---|
| 协议 | **U2F / CTAP1**，不是 CTAP2 —— 没有 resident key（passkey）、没有 clientPin |
| 弹窗 | 一个 pinentry **确认框**（OK / Cancel），不是让你输 PIN 的输入框 |
| 密钥 | 每个站点一对，由 TPM 的 Owner 层级派生子密钥；换 TPM / 清 TPM 就全丢 |
| 认证强度 | 与浏览器同机，抗钓鱼弱于真硬件 key；但比纯 TOTP 强（origin 绑定） |

**这意味着**：它适合"插上/确认一下"式的 security key 流程；如果站点强制要求
passkey（resident key）或强制 userVerification，它会不认。npm 属于前者，可以试。

> 说明：我最初说它"用 pinentry 输 PIN"是不准确的——读源码后确认，
> `pinentry.Confirm()` 只弹确认框，对应的是 U2F 的"按键"（user presence），不是 PIN。
> 想要真·输密码，需要自写一个 Assuan pinentry 垫片（高级玩法，见文末）。

## 文件

```
tpm-fido/
├── tpm-fido        静态二进制
├── install.sh      安装（需要 sudo）
├── uninstall.sh    卸载
└── src/            上游源码
```

## 安装

```bash
cd ~/next/dsh-zhongzhong/tpm-fido
sudo bash install.sh          # 加 --no-autostart 可以不设登录自启动
```

脚本会做这些事：

1. 检查 `/dev/tpmrm0`（TPM 2.0）和 `/dev/uhid`，缺了就先 `modprobe`
2. 安装二进制到 `/usr/local/bin/tpm-fido`
3. 把你的用户加进 `tss` 组（`/dev/tpmrm0` 的属组）
4. 写 `/etc/udev/rules.d/99-tpm-fido.rules`：
   - `/dev/uhid` → `tss` 组、0660
   - `hidraw*` → `TAG+="uaccess"`（Chrome 要读它造出来的 FIDO 设备）
5. `echo uhid > /etc/modules-load.d/uhid.conf`，开机自动加载
6. 可选：写 `~/.config/autostart/tpm-fido.desktop` 做登录自启

装完**注销重登**（或至少 `newgrp tss`），让组权限生效。

## 启动与自检

```bash
tpm-fido
```

保持这个终端开着。正常现象：

```
got VersionCmd
```

出现这行说明 **Chrome 已经把它当安全密钥看见了**（Chrome 会周期性发 U2F_VERSION 探测）。
如果没有这行，看下面的排错表。

再确认一次权限：

```bash
ls -l /dev/uhid /dev/tpmrm0
id -nG | tr ' ' '\n' | grep tss
```

## 在 npm 上注册

1. Chrome 打开 npmjs.com → 账号 → **Two-Factor Authentication** → **Add security key**
2. 这次不应该再出二维码，而是直接弹"使用安全密钥"→ 选中 `tpm-fido`
3. 桌面会弹一个 **"TPM-FIDO / FIDO Confirm Register"** 的小窗 → 点 **OK**
4. npm 页面显示注册成功，给它起个名字（如 `tpm-fido@bian-PC`）
5. **立刻把 recovery codes 存到别处**（手机备忘录/打印）

日常登录时同理：密码 → 安全密钥 → 确认框点 OK。

## 排错

| 现象 | 原因 | 处理 |
|---|---|---|
| `panic: stat /dev/tpmrm0` | TPM 设备没暴露 | BIOS 开 Intel PTT/fTPM；`sudo modprobe tpm_tis` |
| `open /dev/uhid: permission denied` | 不在 `tss` 组 / udev 没生效 | 重新登录；`sudo udevadm trigger --name-match=uhid` |
| 启动就 `create fido hid error` | `/dev/uhid` 不存在 | `sudo modprobe uhid`，确认内核有 CONFIG_UHID |
| 没有 `got VersionCmd` | Chrome 没枚举到设备 | 确认 Chrome 是同一用户、重启 Chrome；`sudo udevadm monitor` 看有没有 hidraw 事件 |
| 有 `VersionCmd` 但注册失败 | 站点要求 UV/passkey | 改用 TOTP，或先在手机浏览器上注册 |
| 确认框一闪而过/不出现 | 没有 GUI pinentry | `sudo apt install pinentry-gnome3`，确认 `pinentry-gnome3` 在 PATH |
| TPM 报权限/句柄错误 | TPM 被占用（双系统 BitLocker 等） | 重启后先进 Linux；不要随意 `tpm2_clear` |
| Chrome 里设备名奇怪 | 描述符里固定 VID=0x15d9 | 正常现象，不影响使用 |

看 udev 是否真的给 hidraw 加了 ACL：

```bash
getfacl /dev/hidraw* 2>/dev/null | head -20
```

## 卸载

```bash
sudo bash uninstall.sh
```

TPM 里已生成的密钥不会删；想清理就在 npm 侧删掉那个 security key。

## 风险与边界

- **同机软件令牌**：恶意程序拿到你的桌面会话，就能代替你点确认。硬件 key 的隔离性它没有。
- **TPM 绑定**：清 TPM / 换主板 / 重装到另一台机器，这把 key 全部失效 —— **恢复码必须另存**。
- **U2F 只保护不泄露私钥**，不保护"你点了确认"这件事本身；钓鱼站点若能让你在真域名之外确认，仍可能中招（U2F 的 origin 绑定能挡大部分）。
- 绑到 npm 后，建议再配一个 TOTP 或第二把 key，避免单点。

## 附：想要"真·输 PIN"（可选，未实现）

tpm-fido 用 `exec.LookPath` 在 PATH 里找 `pinentry-gnome3` 之类的 GUI 垫片，然后走
Assuan 协议发 `CONFIRM`。理论上可以放一个同名脚本在 PATH 前面，收到 `CONFIRM` 时
先弹密码框，验证通过再回 `OK`，就得到了"输 PIN 才放行"的效果。需要处理
`OPTION` / `SETDESC` / `SETPROMPT` / `CONFIRM` / `BYE` 几个 Assuan 命令，
属于折腾项，先确认基础流程能跑通再说。

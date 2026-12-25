# package/lean

Packages from Lean's trees, or the ones QWRT ships, that the feeds PonWrt
uses do not provide in a usable form.

LuCI packages from [coolsnowwolf/luci](https://github.com/coolsnowwolf/luci)
(branch `openwrt-25.12`):

| Package | Upstream path and commit | Local changes |
|---|---|---|
| luci-app-turboacc | `applications/luci-app-turboacc` at `2fa3f68a78e875fee86d9f9d55e38641834db225`; Lean removed the app in `c27505b8d75e577a14f8af8653b6f063c551b1f8`, so this copy is kept as is | `luci.mk` include path; firewall4/nftables flow offloading only (drop iptables, fast-classifier and shortcut-fe engines); depend on `luci-lua-runtime` and `luci-lib-jsonc` for the Lua rpcd backend; detect `nft_flow_offload.ko` and `nft_fullcone.ko`; fullcone mode 2 (Broadcom) sets firewall4's `brcm_fullcone`, see below |
| luci-theme-design | `themes/luci-theme-design` at `14fa4bf23d900ee7dec84a9119cf2a125610d3fc` | `luci.mk` include path |

turboacc enables hardware flow offloading on Airoha, so the PPE forwards
established flows without the CPU. Packet steering (Network → Interfaces →
Global network options) stays at netifd's default, which is on. It only
affects traffic that still goes through the CPU, such as proxies, Samba and
other services on the router, and can be turned off there.

## luci-app-airoha-npu

From [rchen14b/luci-app-airoha-npu](https://github.com/rchen14b/luci-app-airoha-npu)
(commit `14521b8414da1e98517a295d8ec267087c7dde8e`, Apache-2.0), the package
at the top of that repository; its `luci-app-airoha-npu/` directory is an
older copy and is not used. It replaces the copy from Lean's luci tree, which
was based on the same project's 1.0.1. Local changes:

- A `zh_Hans` translation, as upstream only ships Spanish. Strings that still
  match keep the wording of Lean's translation.
- The Spanish translation takes upstream's translations as of `561263e`
  (2026-11-27; upstream changed only translations after `14521b84`) for
  every string the page still uses unchanged.
- `setOverclock` only accepts a plain decimal number. Upstream's range check
  uses `test`, which fails on anything else and so lets it through: `abc`
  then programs a PCW of 0 (0 MHz, which would stop the CPU clock) and
  `0x5000` one for 7650 MHz. The page always sends a number, so this only
  guards direct ubus calls.
- Dark mode on themes without LuCI's colour tier. The page takes its colours
  from the custom properties bootstrap exports and falls back to light ones;
  argon and design (the default theme here) export none, so in their dark
  mode some labels were dark on dark. When the tier is missing and the
  background behind the view is dark, the view sets the tier itself, and the
  poll repeats the check so a switch of the system colour scheme is
  followed. bootstrap, and the light mode of every theme, render as upstream.
- The NPU firmware version comes from the driver's boot message ("NPU fw
  version"), falling back to the firmware file the DTS names, or else to the
  driver's default for the NPU's compatible, as Lean did in coolsnowwolf/luci
  `ff1f7d12fe3499f38762b4a6e146abbc8d02ea66`. Upstream only reads the DTS
  `firmware-name`, which the XG-040G-MD's DTS does not set, so the page
  showed "Unknown" there.
- The CDM cards show only the last refresh interval: the hardware-forwarded
  share and the CPU, HWF and TX packet rates. Upstream shows the
  since-boot ratio and totals of the 32-bit counters, a long-term average
  that drifts slowly and jumps when a counter wraps. The cards say
  "measuring" until a second sample exists; a wrap is handled, a reset
  skips one sample. CDM1 is QDMA0, the LAN side, and CDM2 is QDMA1, the WAN
  side with the PON on GDM2.
- The GDM cards show TX, RX and drop rates over the same interval, from the
  kernel's counters for the interface whose DT node is that GDM's
  `ethernet@n`. Upstream read the GDM MIB registers with `devmem`, but the
  driver clears them on every stats read and splits them per channel on
  GDM3/GDM4, so they only held what one channel saw since something last
  read `/proc/net/dev`. The cards are labelled for AN7581 boards (internal
  switch, PON, SerDes port) plus the interface name, instead of upstream's
  labels for another board.
- An EIP93 card. The engine and its driver keep no statistics, and 6.18
  has no crypto operation counters, so the card shows the engine's
  interrupt rate over the same interval (the driver drains several results
  per interrupt, so this is activity, not an operation count) and the
  AES-GCM keys mihomo holds on it: the references to the
  `gcm_base(ctr(aes-eip93),...)` instance in `/proc/crypto` beyond the one
  its registration holds. mihomo binds one AF_ALG transform per key, up to
  128, and releases it when Go collects the cipher, so the count trails
  closed connections.
- The page refreshes at LuCI's interval (`luci.main.pollinterval`, 5 s by
  default) instead of a fixed 5 s.
- README without the screenshots.

The page reads and programs the CPU PLL through `devmem`, which
`configs/an7581.config` already provides (`CONFIG_KERNEL_DEVMEM` and the
busybox `devmem` applet). An overclock lasts until the next reboot, governor
change or thermal trip: the last two make the firmware reprogram the PLL.

The page's governor list is what the kernel offers. On AN7581 the default
is schedutil (`target/linux/airoha/an7581/config-6.18`, as on filogic and
rockchip), which follows the scheduler's load signal and can change the
frequency about every 1.5 ms. ondemand, the previous default, samples idle
time every 20 ms at HZ=100. `CONFIG_IRQ_TIME_ACCOUNTING` lets schedutil see
time spent in interrupts and softirqs, where the CPU forwards the packets
the PPE does not; without it that time is invisible to the load signal.
ondemand, conservative, performance, powersave and userspace stay
available. A change on the page lasts until the next reboot.

## luci-app-pon-setup

Lean's setup wizard, copied from
[coolsnowwolf/packages](https://github.com/coolsnowwolf/packages)
(`pon/luci-app-pon-setup` 0.1.0-10 at
`3db398fd54bf8941d6bdaa25cbcf9dd7fe5217e9`, Apache-2.0). Four steps on
Network → PON Setup Wizard cover what otherwise takes three pages: PON
registration, the PPPoE or DHCP WAN with its VLAN, and IPTV on a LAN port of
its own or tagged on the cable of a LAN port. It writes the same `pon` and
`network` options as the PON and Interfaces pages, so either can be used
later. For IPTV with a separate multicast VLAN, a hotplug script adds tc
filters that let only IPv4 multicast in from that VLAN and nothing out.

An IPTV setup made on the IPTV page (luci-app-iptv) is kept. That page also
has the choice of the VLAN that carries IGMP, which the wizard always sends
in the upstream VLAN. To move from the wizard's IPTV to that page, turn it
off in the wizard first: both need a VLAN device for the same VLAN, and the
kernel allows one.

While the package is installed, a saved change to `pon`, also one made on the
PON page, restarts the line at once. Without it a new mode or identity waits
for the next time the interface goes up. Local changes:

- The VLANs the OLT set up on the line are offered as buttons below each VLAN
  field, taken from `pondctl status`. The page says so when the line is not
  registered yet or the OLT listed none.
- GPON is not offered. `kmod-airoha-xpon` has no GPON MAC, although the
  device tree names its registers, which is what upstream looks at.
- A VLAN device made by hand on the PON interface is recognised under any
  name and stays the WAN device while its VLAN is selected.
- While the IPTV page is in use, the wizard links to it and refuses its VLANs
  for the Internet connection, where they could not work.
- The first step says when the line is already registered, or when the OLT
  rejected the LOID.
- Next, Back and Disabled have a translation context. LuCI merges the
  catalogues of all packages, and another one's wording for Next replaced the
  wizard's.

## luci-app-openvpn-server

VPN → OpenVPN server, after the page in
[coolsnowwolf/luci](https://github.com/coolsnowwolf/luci)
(`applications/luci-app-openvpn-server` 3.0.1-4 at
`461f33c9504c9677d234793b0c8a8c2d7727ff44`, Apache-2.0). That package, like
the one in ImmortalWrt's LuCI feed, fills `/etc/config/openvpn` for
`/etc/init.d/openvpn`, which the packages feed dropped with OpenVPN 2.7. What
is left there is a netifd protocol (luci-proto-openvpn) that treats every
tunnel as an uplink: right for connecting the router to another server, wrong
for serving clients. So this copy keeps the idea of Lean's page and brings a
service of its own:

- `/etc/init.d/openvpn-server` runs one server on `ovpns0` with the kernel's
  data path. ChaCha20-Poly1305 comes first, as the CPU has no AES
  instructions.
- The firewall zone, its forwardings and the open port belong to the running
  service (procd's `firewall` data), so they are gone when it is off and
  `/etc/config/firewall` stays as it is.
- `openssl` makes the keys on the first start or the first download, instead
  of easy-rsa. All devices share one client certificate. The CA's key is not
  kept; "Replace the keys" makes a new set and locks out all old profiles.
- The browser builds the profile from the form, so it matches what the page
  shows. The page warns when the WAN address is private or carrier-grade NAT.

## luci-app-ipsec-vpnd

VPN → IPsec VPN server, after the page in
[immortalwrt/luci](https://github.com/immortalwrt/luci)
(`applications/luci-app-ipsec-vpnd` at
`d350e7c51abb1a82488bc9c90ba65e4c5604e8b9`, GPL-3.0-only). That package writes
`/etc/ipsec.conf` for the `ipsec` starter, which strongSwan 6 in the packages
feed no longer has, and encrypts in user space. Here:

- The service writes `/var/ipsec-vpnd.conf`, which `/etc/swanctl/conf.d`
  includes. Connections of the user's own in `/etc/config/ipsec` keep
  working next to it; without any, strongSwan only runs while the server is
  on.
- IKEv2 with the pre-shared key for Android 12 and later, besides IKEv1 with
  the key and an account for iPhones, Macs and older Android.
- The kernel encrypts, on the xfrm interface `ipsec0`. ChaCha20-Poly1305 comes
  first where the client knows it.
- The firewall zone and ports 500 and 4500 belong to the running service, as
  above.

IPsec does not use the EIP93 engine, see
`target/linux/airoha/patches-6.18/981-xfrm-only-use-synchronous-crypto-for-AH-and-ESP.patch`.

## luci-app-xupnpd

From [jarod360/luci-app-xupnpd](https://github.com/jarod360/luci-app-xupnpd)
(commit `4afbcc53ae6cdde1527548172f3e502107eef539`, Apache-2.0 per its
Makefile header), the same code QWRT ships. That repository could no longer
be fetched in November 2026, so this copy is the reference. Local changes:

- No `/etc/init.d/xupnpd` or `/etc/config/xupnpd` of its own: they would
  collide with the xupnpd package's files, which apk refuses. The xupnpd
  copy below provides both and honours the `enabled` option.
- Depend on `luci-compat` for the Lua CBI page and add an rpcd ACL.
- Translations moved to `po/zh_Hans`, where `luci.mk` looks for them.
- No bundled ISP-specific `iptv.m3u` and no uci-defaults script; dropped the
  unused "Broadcast for LAN Only" option. Clearing the playlist text box
  now empties the playlist, and saving it sends xupnpd SIGUSR1 so the new
  list is picked up without a restart.

## xupnpd

Copied from the ImmortalWrt packages feed (`multimedia/xupnpd`, commit
`e731ba76764082d9db71de60f1ddac43f4114101`) so its init script can read
`/etc/config/xupnpd`, which the package now ships with `enabled` off. The
service only starts when `enabled` is set, and a reload trigger starts or
stops it whenever the `xupnpd` config changes. Packages in `package/` take
precedence over feeds, so `./scripts/feeds install -a` skips the feed copy.

## mihomo

Copied from [fw876/helloworld](https://github.com/fw876/helloworld)
(commit `a8ae1e4a7e0a8753cbfcca83d7f4bb2356d87014`), updated here to mihomo
1.19.36, with upx taken from `$(STAGING_DIR_HOSTPKG)`, where the packages
feed installs it (Lean's tree builds upx under `tools/`). Packages in
`package/` take precedence over feeds, so `./scripts/feeds install -a`
skips the helloworld copy.

helloworld's copy carries Lean's AN7581 EIP93 patch (`patches/` and
`README.eip93.md`, both unchanged): arm64 builds compile Go's AES-GCM with a
private overlay that hands AES-CTR to the EIP93 engine through AF_ALG and
falls back to software whenever that fails. It needs the EIP93 driver and
the AF_ALG, GCM, GHASH and CTR modules, which `configs/xg-040g-md-qwrt.config`
selects; QWRT's `kmod-crypto-hw-airoha-eip93` is `kmod-crypto-hw-eip93`
here. Set `MIHOMO_EIP93=off` in mihomo's environment to turn it off. The
EIP93 card on the NPU page shows whether the engine is working and how
many keys mihomo holds on it.

SSR-Plus runs `/usr/bin/mihomo` itself. OpenClash runs
`/etc/openclash/core/clash_meta`, normally its own download without the
EIP93 path, so a first-boot script (`files/openclash-core.defaults`, a
local addition) links that path to `/usr/bin/mihomo` when OpenClash is
installed and no core is there yet. Updating the core from OpenClash
replaces the link with the download; `ln -sf /usr/bin/mihomo
/etc/openclash/core/clash_meta` restores it. The Smart core type needs
OpenClash's own core.

Between firmware releases, `.github/workflows/mihomo-eip93.yml` runs daily.
When MetaCubeX/mihomo has a release not yet published here, it applies
the patches from helloworld's `mihomo/` at its current commit and builds
linux/arm64 with Go 1.27.5 (keep `GO_VERSION` in step with `lang/golang`),
`with_gvisor` and the overlay. It runs the overlay's gate and fallback
tests under qemu, then publishes the `mihomo-eip93` release:
`clash-linux-arm64.tar.gz` (UPX, OpenClash's core format),
`mihomo-linux-arm64.gz` (no UPX), `version.txt` (version and the core's
SHA-256) and `sha256sums`. If the patch or the overlay no longer fits a new
release, the run fails and nothing is published.

`/usr/bin/mihomo-eip93-update` (a local addition) installs that build as
OpenClash's Meta core. It checks both checksums and that the core reports
the published version, replaces the core with a rename, and restarts
OpenClash if it is running. It skips the update when the core already is
that version and either is the firmware's own mihomo or matches the
published checksum; `-f` installs regardless. Downloads go through
OpenClash's GitHub accelerator when one is set, then directly. Run it by
hand or from cron, e.g. `30 4 * * * /usr/bin/mihomo-eip93-update`. Turn
off OpenClash's own core auto-update, which would install its download
over it.

There is no prebuilt source tarball on the mirrors, so the build packs one
from a git checkout. The tarball is the same whether or not the build runs
as root.

To update, set `PKG_VERSION`, check that the patch still applies, and
refresh the hash:

    make package/lean/mihomo/download PKG_MIRROR_HASH=skip
    make package/lean/mihomo/check FIXUP=1

## Broadcom fullcone NAT

turboacc's "Broadcom Fullcone NAT1" mode, ported from
[coolsnowwolf/lede](https://github.com/coolsnowwolf/lede) (commit
`0bf8f083b1c6b55770d1bb71e6a5402ee90e35cb`). It lives outside this
directory:

| Path | Source |
|---|---|
| `target/linux/generic/hack-6.18/983-add-bcm-fullconenat-to-nft.patch`, `985-netfilter-bcm-fullcone-reserve-expectation-early.patch` | Lean, unchanged |
| `target/linux/generic/hack-6.18/982-add-bcm-fullconenat-support.patch` | Lean's, refreshed for 6.18.66, and the fullcone path zeroes the whole `nf_nat_range2` as 6.18.66 does for the plain one (upstream `d1bb235aa409`): the range inherits the rule's flags, so `base_proto` must not be left uninitialised |
| `target/linux/generic/hack-6.18/986-netfilter-bcm-fullcone-do-not-unregister-helper.patch` | local: 982 unregisters a helper that was never registered, which crashes when `nft_masq` is unloaded |
| `package/libs/libnftnl/patches/002-libnftnl-add-masquerade-fullcone-flag.patch`, `package/network/utils/nftables/patches/103-nftables-add-masquerade-fullcone-flag.patch`, `104-fix-fullcone-json-parsing.patch` | Lean's, refreshed for libnftnl 1.3.2 and nftables 1.1.7, where 103's scanner hunk now sits on the `<*>` keyword rules; 104 also fixes a crash parsing JSON `redirect` statements |
| `package/network/config/firewall4/patches/002-firewall4-add-brcm-fullcone-mode.patch` | Lean's, but selected with `brcm_fullcone '1'` next to `fullcone '1'` (Lean's `fullcone '2'` also works), because LuCI's firewall page shows fullcone as a checkbox and would reset `2` to off |
| `package/network/config/firewall4/patches/003-firewall4-define-fullcone-for-ipv6-masquerading.patch` | Lean's `007-fix-ipv6-masquerade-fullcone-argument.patch` (coolsnowwolf/lede `d56e7fe`): 002 makes the masquerade template read `fullcone`, and fw4 renders in strict mode, so a zone with `masq6` and without `fullcone6` failed to load |
| `package/kernel/linux/files/sysctl-nf-conntrack.conf` | `nf_conntrack_expect_max=16384`, as in Lean's tree |

The kernel puts a `BCM-NAT` helper on the first conntrack of each IPv4 UDP
mapping and keeps the mapping open through a conntrack expectation:

- Only IPv4 UDP is covered. TCP and IPv6 are masqueraded as usual.
- Conntracks with a helper are never flow offloaded, so the first
  connection of each mapping stays on the CPU path. Later connections that
  reuse the mapping, and inbound ones, can still be offloaded.
- With 985, a new UDP flow is dropped when the expectation table is full,
  hence the larger `nf_conntrack_expect_max`.

Tested on an XG-040G-MD, and in User-Mode Linux built from the same 6.18.52
kernel with these patches. On 6.18.55 the kernel patches apply unchanged,
and nft 1.1.7 emits `masq fullcone 1` for `masquerade fullcone`. On 6.18.66
982 needed a refresh; 983, 985 and 986 apply unchanged.

Lean's tree also has `984-netfilter-reserve-unconfirmed-nat-tuples.patch`,
which is not taken: it is not part of the fullcone mode, and it serialises
the NAT tuple selection of every new connection behind a global lock.

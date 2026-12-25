# feed-patches

Patches for packages that stay in their feeds, for changes too small to
justify a copy in `package/`. `feed-patches/<feed>/*.patch` applies to
`feeds/<feed>` with `-p1`. The release workflows run
`./feed-patches/apply.sh` after `./scripts/feeds update -a`; run it there
in a local build too. A patch that is already applied is skipped, and one
that no longer applies stops the script.

## luci

`0001-luci-base-raise-the-request-field-limit-to-10-MB.patch` raises
`HTTP_MAX_CONTENT` in `modules/luci-base/ucode/http.uc` from 100 kB to
10 MB. LuCI rejects a form field larger than that, and OpenClash's config
file page carries the whole config in two text areas, so with a config over
100 kB every Apply on that page failed with "the value exceeds the maximum
allow size". The limit is the same in Lean's tree.

## packages

`0001-zerotier-don-t-wait-for-the-daemon-while-it-is-disabled.patch` keeps
ZeroTier's init script from waiting ten seconds on every boot for a daemon
that is not there, which is the default. Only ImmortalWrt's copy of the
script opens ports in the firewall and so has the wait.

`0002-openvpn-leave-the-uplink-s-default-route-alone.patch` is for the
router as a client of another OpenVPN server (Network → Interfaces, protocol
OpenVPN). The feed's script sent all traffic through every tunnel, also
when the server only offers its own network, and the router was left
without a default route when the tunnel went. All traffic now goes through
the tunnel only if the server or the profile asks for it.

## pon_userspace

`0001-airoha-ponctl-use-the-Rust-toolchain-of-the-main-tree.patch` points
`airoha-ponctl` at `include/rust-package.mk`. The packages feed dropped
`lang/rust` on 2026-12-20, after ImmortalWrt had moved the Rust toolchain
into the main tree, and without it the package has no build rules and the
image has no `ponctl`. Drop the patch once pbs05's feed makes the change.

`0002-luci-app-iptv-offer-the-VLANs-the-operator-set-up.patch` lists the
VLANs the OLT set up on the line in the VLAN fields of the IPTV page
(Network → IPTV), taken from `pondctl status`, so their numbers no longer
have to be looked up. Other VLANs can still be typed in.

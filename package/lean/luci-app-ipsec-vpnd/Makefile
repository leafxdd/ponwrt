# SPDX-License-Identifier: GPL-3.0-only

include $(TOPDIR)/rules.mk

LUCI_TITLE:=IPsec VPN server
LUCI_DESCRIPTION:=An IPsec server for the VPN clients built into phones (IKEv2 and IKEv1 with a pre-shared key)
LUCI_DEPENDS:=+strongswan +strongswan-charon +strongswan-swanctl \
	+strongswan-mod-kernel-netlink +strongswan-mod-openssl \
	+strongswan-mod-random +strongswan-mod-socket-default \
	+strongswan-mod-xauth-generic \
	+kmod-xfrm-interface +kmod-crypto-chacha20poly1305 +kmod-crypto-sha256 \
	+ip-full
LUCI_PKGARCH:=all

PKG_LICENSE:=GPL-3.0-only
PKG_VERSION:=2.0.0
PKG_RELEASE:=1

define Package/luci-app-ipsec-vpnd/conffiles
/etc/config/ipsec-vpnd
endef

include $(TOPDIR)/feeds/luci/luci.mk

# call BuildPackage - OpenWrt buildroot signature

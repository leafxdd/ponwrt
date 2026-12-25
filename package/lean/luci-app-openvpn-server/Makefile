# SPDX-License-Identifier: Apache-2.0

include $(TOPDIR)/rules.mk

LUCI_TITLE:=OpenVPN server
LUCI_DESCRIPTION:=An OpenVPN server with one client profile to download
LUCI_DEPENDS:=+openvpn-openssl +openssl-util +kmod-tun
LUCI_PKGARCH:=all

PKG_LICENSE:=Apache-2.0
PKG_VERSION:=4.0.0
PKG_RELEASE:=1

define Package/luci-app-openvpn-server/conffiles
/etc/config/openvpn-server
endef

include $(TOPDIR)/feeds/luci/luci.mk

# call BuildPackage - OpenWrt buildroot signature

/* SPDX-License-Identifier: GPL-3.0-only
 *
 * After ImmortalWrt's IPsec VPN page, Copyright (C) 2022 ImmortalWrt.org
 */

'use strict';
'require dom';
'require form';
'require fs';
'require network';
'require poll';
'require rpc';
'require validation';
'require view';

const callServiceList = rpc.declare({
	object: 'service',
	method: 'list',
	params: [ 'name' ],
	expect: { '': {} }
});

/* strongSwan may also run for other connections: the config file only exists
 * while the server is on. */
function isRunning() {
	return Promise.all([
		L.resolveDefault(callServiceList('swanctl'), {}),
		L.resolveDefault(fs.stat('/var/ipsec-vpnd.conf'))
	]).then(([ res, conf ]) =>
		!!conf && !!res?.swanctl?.instances?.instance1?.running);
}

/* swanctl nests "name {" sections, "name = [" lists and "name = value" lines,
 * with one outer section for each session. */
function parseSessions(text) {
	const sessions = [], stack = [];

	for (let line of (text || '').split('\n')) {
		const top = stack[stack.length - 1];
		let match;

		line = line.trim();

		if (line == '}' || line == ']') {
			stack.pop();
		}
		else if ((match = line.match(/^(.+) \{$/)) != null) {
			const section = {};

			if (top)
				top[match[1]] = section;
			else
				sessions.push(section);

			stack.push(section);
		}
		else if (Array.isArray(top)) {
			top.push(line);
		}
		else if (top && (match = line.match(/^(\S+) = (.*)$/)) != null) {
			if (match[2] == '[')
				stack.push(top[match[1]] = []);
			else
				top[match[1]] = match[2];
		}
	}

	return sessions;
}

function parseClients(text) {
	const clients = [];

	for (const session of parseSessions(text)) {
		for (const [ name, sa ] of Object.entries(session)) {
			if (!name.startsWith('ipsec-vpnd-') || sa.state != 'ESTABLISHED')
				continue;

			const tunnels = Object.values(sa['child-sas'] || {});
			const sum = key => tunnels.reduce((n, tunnel) => n + (+tunnel[key] || 0), 0);

			clients.push([
				sa['remote-xauth-id'] || sa['remote-id'],
				sa['remote-host'],
				(sa['remote-vips'] || []).join(', '),
				'%t'.format(sa.established),
				'%1024.1mB'.format(sum('bytes-in')),
				'%1024.1mB'.format(sum('bytes-out')),
				'IKEv' + sa.version
			]);
		}
	}

	return clients;
}

/* Private and carrier-grade NAT addresses can't be reached from outside. */
function isPublicIPv4(addr) {
	const [ a, b ] = addr.split('.').map(Number);

	return !(a == 10 || (a == 100 && b >= 64 && b < 128) ||
		(a == 169 && b == 254) || (a == 172 && b >= 16 && b < 32) ||
		(a == 192 && b == 168));
}

function toRange(cidr) {
	const [ addr, bits ] = cidr.split('/');
	const n = addr.split('.').reduce((sum, octet) => sum * 256 + +octet, 0);
	const size = 2 ** (32 - bits);

	return [ n - n % size, n - n % size + size - 1 ];
}

function overlaps(a, b) {
	const [ from, to ] = toRange(a), [ from2, to2 ] = toRange(b);

	return from <= to2 && from2 <= to;
}

return view.extend({
	load() {
		return Promise.all([
			L.resolveDefault(network.getWANNetworks(), []),
			L.resolveDefault(network.getNetwork('lan')),
			isRunning()
		]);
	},

	render([ wans, lan, running ]) {
		const wanAddress = wans.map(net => net.getIPAddr()).filter(addr => addr)[0];
		const lanSubnets = lan?.getIPAddrs() || [];
		const status = E('div');
		const clients = E('table', { 'class': 'table' }, [
			E('tr', { 'class': 'tr table-titles' }, [
				E('th', { 'class': 'th' }, _('Account or identifier')),
				E('th', { 'class': 'th' }, _('Connected from')),
				E('th', { 'class': 'th' }, _('VPN address')),
				E('th', { 'class': 'th' }, _('Connected for')),
				E('th', { 'class': 'th' }, _('From the client')),
				E('th', { 'class': 'th' }, _('To the client')),
				E('th', { 'class': 'th' }, _('Protocol'))
			])
		]);
		let m, s, o;

		const showStatus = on => dom.content(status, on
			? E('em', { 'style': 'color:green' }, E('strong', _('The server is running')))
			: E('em', { 'style': 'color:red' }, E('strong', _('The server is not running'))));

		const update = () => isRunning().then(on => {
			showStatus(on);

			return on
				? L.resolveDefault(fs.exec('/usr/sbin/swanctl', [ '--list-sas', '--pretty' ]), {})
				: {};
		}).then(res => cbi_update_table(clients, parseClients(res.stdout),
			E('em', _('No client is connected'))));

		m = new form.Map('ipsec-vpnd', _('IPsec VPN server'),
			_('Connects phones and computers outside to the home network with the VPN client they come with. No app is needed.'));

		s = m.section(form.TypedSection);
		s.anonymous = true;
		s.render = () => E('div', { 'class': 'cbi-section' }, [
			status,
			wanAddress && !isPublicIPv4(wanAddress)
				? E('div', { 'class': 'alert-message warning' },
					_('The provider gives this router no public IPv4 address (%s). Devices outside can reach it over IPv6 at best. Ask the provider for a public address, or use ZeroTier, which works without one.').format(wanAddress))
				: ''
		]);

		s = m.section(form.NamedSection, 'server', 'ipsec-vpnd', _('Settings'),
			_('The firewall opens UDP ports 500 and 4500 while the server runs.'));

		o = s.option(form.Flag, 'enabled', _('Enable'));
		o.rmempty = false;

		o = s.option(form.Value, 'psk', _('Pre-shared key'),
			_('Every client needs it. Whoever knows it can get into the home network, so make it long.'));
		o.datatype = 'minlength(8)';
		o.password = true;
		o.validate = function(section_id, value) {
			return value || this.section.formvalue(section_id, 'enabled') != '1'
				? true : _('The server needs a pre-shared key');
		};

		o = s.option(form.Value, 'network', _('Client network'),
			_('Clients get an address from this range. It must differ from the home network.'));
		o.default = '192.168.200.0/24';
		o.rmempty = false;
		// Checks the address too: with the type cidr4, LuCI passes on nothing
		// but the prefix length
		o.validate = (section_id, value) => {
			const [ , addr, bits ] = value.match(/^([\d.]+)\/(\d+)$/) || [];

			if (!addr || !validation.parseIPv4(addr) || bits < 16 || bits > 29)
				return _('Enter an IPv4 network with a prefix length from 16 to 29, such as %s').format('192.168.200.0/24');

			const subnet = lanSubnets.find(subnet => overlaps(subnet, value));

			return subnet ? _('This overlaps with the home network %s').format(subnet) : true;
		};

		o = s.option(form.Value, 'dns', _('DNS server for clients'),
			_('If empty, clients ask this router.'));
		o.datatype = 'ip4addr("nomask")';

		s = m.section(form.TableSection, 'user', _('Accounts'),
			_('Only iPhone, iPad and Mac with the type "IPSec", and Android up to version 11, ask for an account and its password.'));
		s.anonymous = true;
		s.addremove = true;

		o = s.option(form.Value, 'name', _('Account'));
		o.rmempty = false;
		o.validate = (section_id, value) => /^[\w.@-]+$/.test(value)
			? true : _('Use letters, digits and the characters . _ @ -');

		o = s.option(form.Value, 'password', _('Password'));
		o.password = true;
		o.rmempty = false;

		s = m.section(form.TypedSection);
		s.anonymous = true;
		s.render = () => E('div', { 'class': 'cbi-section' }, [
			E('h3', _('Connected clients')),
			clients
		]);

		s = m.section(form.TypedSection);
		s.anonymous = true;
		s.render = () => E('div', { 'class': 'cbi-section' }, [
			E('h3', _('Settings on the device')),
			E('p', _('The server address is the public address or DDNS name of this router.')),
			E('ul', [
				E('li', _('iPhone, iPad and Mac: type "IPSec", an account with its password, and the pre-shared key as the secret. Leave the group name empty.')),
				E('li', _('Android 12 and later: type "IKEv2/IPSec PSK", any name as the IPSec identifier, and the pre-shared key.')),
				E('li', _('Android up to 11: type "IPSec Xauth PSK", the pre-shared key, and an account with its password. Leave the IPSec identifier empty.')),
				E('li', _('Windows has no client for a pre-shared key. Use OpenVPN or ZeroTier there.'))
			])
		]);

		showStatus(running);
		poll.add(update);

		return m.render();
	}
});

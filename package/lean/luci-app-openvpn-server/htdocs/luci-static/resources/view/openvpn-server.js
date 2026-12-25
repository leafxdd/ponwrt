/* SPDX-License-Identifier: Apache-2.0
 *
 * After Lean's OpenVPN server page (coolsnowwolf/luci).
 */

'use strict';
'require dom';
'require form';
'require fs';
'require network';
'require poll';
'require rpc';
'require ui';
'require validation';
'require view';

const KEYS_DIR = '/etc/openvpn-server/';
const KEYS_CMD = '/usr/libexec/openvpn-server-keys';

const callServiceList = rpc.declare({
	object: 'service',
	method: 'list',
	params: [ 'name' ],
	expect: { '': {} }
});

function isRunning() {
	return L.resolveDefault(callServiceList('openvpn-server'), {}).then(res =>
		!!res?.['openvpn-server']?.instances?.instance1?.running);
}

/* A header line in the status file names the columns of the client lines. */
function parseClients(text) {
	const clients = [];
	let columns = [], now = 0;

	for (const line of (text || '').split('\n')) {
		const fields = line.trim().split(',');

		if (fields[0] == 'TIME')
			now = +fields[2];
		else if (fields[0] == 'HEADER' && fields[1] == 'CLIENT_LIST')
			columns = fields.slice(2);
		else if (fields[0] == 'CLIENT_LIST')
			clients.push(Object.fromEntries(columns.map((name, i) => [ name, fields[i + 1] ])));
	}

	return clients.map(c => [
		// Without the protocol: udp6:192.0.2.1:1194, tcp6-server:...
		(c['Real Address'] || '').replace(/^(udp|tcp)[^:]*:/, ''),
		c['Virtual Address'],
		'%t'.format(Math.max(now - c['Connected Since (time_t)'], 0)),
		'%1024.1mB'.format(c['Bytes Received']),
		'%1024.1mB'.format(c['Bytes Sent']),
		c['Data Channel Cipher']
	]);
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

function notifyError(err) {
	ui.addNotification(null, E('p', err.message || String(err)), 'error');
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
				E('th', { 'class': 'th' }, _('Connected from')),
				E('th', { 'class': 'th' }, _('VPN address')),
				E('th', { 'class': 'th' }, _('Connected for')),
				E('th', { 'class': 'th' }, _('From the client')),
				E('th', { 'class': 'th' }, _('To the client')),
				E('th', { 'class': 'th' }, _('Encryption'))
			])
		]);
		let m, s, o;

		const showStatus = on => dom.content(status, on
			? E('em', { 'style': 'color:green' }, E('strong', _('The server is running')))
			: E('em', { 'style': 'color:red' }, E('strong', _('The server is not running'))));

		const update = () => Promise.all([
			isRunning(),
			L.resolveDefault(fs.read('/var/run/openvpn-server.status'), '')
		]).then(([ on, text ]) => {
			showStatus(on);
			cbi_update_table(clients, on ? parseClients(text) : [],
				E('em', _('No client is connected')));
		});

		m = new form.Map('openvpn-server', _('OpenVPN server'),
			_('Connects phones and computers outside to the home network. Install the OpenVPN app on the device and open the client profile with it.'));
		this.map = m;
		this.wanAddress = wanAddress;

		s = m.section(form.TypedSection);
		s.anonymous = true;
		s.render = () => E('div', { 'class': 'cbi-section' }, [
			status,
			wanAddress && !isPublicIPv4(wanAddress)
				? E('div', { 'class': 'alert-message warning' },
					_('The provider gives this router no public IPv4 address (%s). Devices outside can reach it over IPv6 at best. Ask the provider for a public address, or use ZeroTier, which works without one.').format(wanAddress))
				: ''
		]);

		s = m.section(form.NamedSection, 'server', 'openvpn-server', _('Settings'));

		o = s.option(form.Flag, 'enabled', _('Enable'));
		o.rmempty = false;

		o = s.option(form.Value, 'address', _('Address of this router'),
			_('The public address or DDNS name under which clients reach this router. It goes into the client profile. If empty, the current WAN address does, which can change when the router dials in again.'));
		o.datatype = 'host';
		o.placeholder = wanAddress || 'example.com';

		o = s.option(form.ListValue, 'proto', _('Protocol'));
		o.value('udp', _('UDP (faster)'));
		o.value('tcp', _('TCP (for networks that block UDP)'));
		o.default = 'udp';
		o.rmempty = false;

		o = s.option(form.Value, 'port', _('Port'),
			_('The firewall opens it while the server runs.'));
		o.datatype = 'and(port,min(1))';
		o.default = '1194';
		o.rmempty = false;

		o = s.option(form.Value, 'network', _('Client network'),
			_('Clients get an address from this range. It must differ from the home network.'));
		o.default = '10.8.0.0/24';
		o.rmempty = false;
		// Checks the address too: with the type cidr4, LuCI passes on nothing
		// but the prefix length
		o.validate = (section_id, value) => {
			const [ , addr, bits ] = value.match(/^([\d.]+)\/(\d+)$/) || [];

			if (!addr || !validation.parseIPv4(addr) || bits < 16 || bits > 29)
				return _('Enter an IPv4 network with a prefix length from 16 to 29, such as %s').format('10.8.0.0/24');

			const subnet = lanSubnets.find(subnet => overlaps(subnet, value));

			return subnet ? _('This overlaps with the home network %s').format(subnet) : true;
		};

		o = s.option(form.Flag, 'gateway', _('Send all traffic through this router'),
			_('Otherwise clients only reach the home network through the VPN, by address, and use their own connection and DNS server for the rest.'));
		o.default = o.enabled;
		o.rmempty = false;

		o = s.option(form.DynamicList, 'push', _('Additional client options'),
			_('OpenVPN options the server sends to every client, for example a route to another network behind this router.'));
		o.placeholder = 'route 192.168.2.0 255.255.255.0';

		s = m.section(form.NamedSection, 'server', 'openvpn-server', _('Client profile'),
			_('One profile serves all devices. Whoever has the file can get into the home network, so do not pass it on.'));

		o = s.option(form.Button, '_download', _('Client profile'));
		o.inputtitle = _('Download');
		o.inputstyle = 'apply';
		o.onclick = () => this.handleDownload().catch(notifyError);

		o = s.option(form.Button, '_renew', _('Keys'),
			_('Replace them when a device with the profile is lost. All profiles downloaded so far stop working.'));
		o.inputtitle = _('Replace the keys');
		o.inputstyle = 'reset';
		o.onclick = () => this.handleRenew();

		s = m.section(form.TypedSection);
		s.anonymous = true;
		s.render = () => E('div', { 'class': 'cbi-section' }, [
			E('h3', _('Connected clients')),
			clients
		]);

		showStatus(running);
		poll.add(update);

		return m.render();
	},

	/* The profile follows what the form shows, saved or not. */
	handleDownload() {
		const value = name => {
			const [ option, section_id ] = this.map.lookupOption(name, 'server');

			return option.formvalue(section_id) || option.default;
		};
		const address = value('address') || this.wanAddress;

		if (!address)
			return Promise.reject(new Error(_('Enter the address of this router first')));

		return fs.exec(KEYS_CMD).then(res => {
			if (res.code)
				throw new Error(res.stderr || _('Cannot create the keys'));

			return Promise.all([ 'ca.crt', 'client.crt', 'client.key', 'tls-crypt.key' ]
				.map(name => fs.read(KEYS_DIR + name)));
		}).then(([ ca, cert, key, tlsCrypt ]) => {
			const tcp = value('proto') == 'tcp';
			const profile = [
				'client',
				'dev tun',
				'proto ' + (tcp ? 'tcp-client' : 'udp'),
				'remote %s %s'.format(address, value('port')),
				// So the server knows at once when a client leaves
				...(tcp ? [] : [ 'explicit-exit-notify 1' ]),
				'nobind',
				'persist-tun',
				'tun-mtu 1400',
				'remote-cert-tls server',
				'verb 3',
				'<ca>', ca.trim(), '</ca>',
				'<cert>', cert.trim(), '</cert>',
				'<key>', key.trim(), '</key>',
				'<tls-crypt>', tlsCrypt.trim(), '</tls-crypt>',
				''
			].join('\n');
			const url = URL.createObjectURL(new Blob([ profile ], { type: 'application/x-openvpn-profile' }));
			const link = E('a', { 'href': url, 'download': 'router.ovpn', 'style': 'display:none' });

			document.body.appendChild(link);
			link.click();
			link.remove();
			window.setTimeout(() => URL.revokeObjectURL(url), 1000);
		});
	},

	handleRenew() {
		ui.showModal(_('Replace the keys'), [
			E('p', _('All profiles downloaded so far stop working, and connected clients are cut off. Every device then needs the new profile.')),
			E('div', { 'class': 'right' }, [
				E('button', { 'class': 'btn', 'click': ui.hideModal }, _('Cancel')),
				' ',
				E('button', {
					'class': 'btn cbi-button-negative',
					'click': ui.createHandlerFn(this, () => fs.exec(KEYS_CMD, [ 'renew' ]).then(res => {
						if (res.code)
							throw new Error(res.stderr || _('Cannot create the keys'));

						ui.addNotification(null, E('p', _('The keys are new. Download the client profile again.')), 'info');
					}).catch(notifyError).finally(ui.hideModal))
				}, _('Replace the keys'))
			])
		]);
	}
});

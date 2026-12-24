'use strict'
/**
 * Configuration generators: Apache, Nginx, MySQL and per-site virtual hosts.
 * Everything is written under <root>/etc so the portable folder stays
 * self-contained and no system install is touched.
 */
const fs = require('fs')
const path = require('path')
const { paths, toPosix } = require('./paths')
const discovery = require('./discovery')

function writeFile (file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, content.replace(/\r?\n/g, '\r\n'), 'utf8')
  return file
}

function q (p) { return `"${toPosix(p)}"` }

/* ------------------------------------------------------------------ Apache */

const APACHE_MODULES = [
  'authz_core', 'authz_host', 'authn_core', 'authn_file', 'access_compat',
  'alias', 'dir', 'mime', 'log_config', 'rewrite', 'headers', 'expires',
  'deflate', 'filter', 'env', 'setenvif', 'autoindex', 'status', 'negotiation',
  'proxy', 'proxy_fcgi', 'ssl', 'socache_shmcb', 'http2',
]

function apacheModuleLines (apacheRuntime, { ssl }) {
  const dir = apacheRuntime && apacheRuntime.modules
  if (!dir) return ''
  const lines = []
  for (const name of APACHE_MODULES) {
    if (name === 'ssl' && !ssl) continue
    if (name === 'http2') continue // optional, not shipped by every build
    const base = name === 'socache_shmcb' ? 'mod_socache_shmcb.so' : `mod_${name}.so`
    if (!fs.existsSync(path.join(dir, base))) continue
    lines.push(`LoadModule ${name}_module modules/${base}`)
  }
  return lines.join('\n')
}

function apacheConf ({ apache, ports, ssl, webRoot, tld, php, phpMode, lan }) {
  const logs = toPosix(paths.logs)
  // Local development is loopback-only unless the user explicitly shares it.
  const bind = lan ? '' : '127.0.0.1:'
  const sslBlock = ssl
    ? `\n# SSL\nListen ${bind}${ports.https} https\nSSLRandomSeed startup builtin\nSSLRandomSeed connect builtin\n`
    : ''
  const moduleBlock = php && phpMode === 'module'
    ? `\n# PHP as a native Apache module (thread-safe builds only)\nLoadModule php_module "${toPosix(php.apacheDll)}"\nPHPIniDir "${toPosix(paths.usr)}/php/${php.version}"\n`
    : ''
  const phpBlock = php && phpMode === 'module'
    ? `\n<FilesMatch "\\.php$">\n  SetHandler application/x-httpd-php\n</FilesMatch>\n`
    : php
      ? `\n<IfModule proxy_fcgi_module>\n  ProxyTimeout 300\n  <FilesMatch "\\.php$">\n    SetHandler "proxy:fcgi://127.0.0.1:${ports.phpFcgi}/"\n  </FilesMatch>\n</IfModule>\n`
      : ''
  return `# Local Server 7 — generated ${new Date().toISOString()}
# Edit templates in resources/templates instead of this file.
Define SRVROOT ${q(apache.dir)}
ServerRoot ${q(apache.dir)}
PidFile ${q(path.join(paths.logs, 'httpd.pid'))}

Listen ${bind}${ports.http}
${sslBlock}
<IfModule socache_shmcb_module>
  SSLSessionCache "shmcb:${toPosix(path.join(paths.logs, 'ssl_scache'))}(512000)"
</IfModule>
ServerName localhost
ServerAdmin admin@localhost
ServerTokens Prod
ServerSignature Off

Timeout 300
KeepAlive On
MaxKeepAliveRequests 200
KeepAliveTimeout 5
ThreadsPerChild 64
MaxConnectionsPerChild 0
EnableMMAP On
EnableSendfile On
HostnameLookups Off
AcceptFilter http none
AcceptFilter https none
Define PHP_FCGI 127.0.0.1:${ports.phpFcgi}

${apacheModuleLines(apache, { ssl })}${moduleBlock}

ErrorLog ${q(path.join(paths.logs, 'apache_error.log'))}
LogLevel warn
<IfModule log_config_module>
  LogFormat "%h %l %u %t \\"%r\\" %>s %b" common
  LogFormat "%h %l %u %t \\"%r\\" %>s %b \\"%{Referer}i\\" \\"%{User-Agent}i\\"" combined
  CustomLog ${q(path.join(paths.logs, 'apache_access.log'))} combined
</IfModule>

<IfModule mime_module>
  TypesConfig ${q(path.join(apache.conf || path.join(apache.dir, 'conf'), 'mime.types'))}
  AddType text/html .shtml
  AddHandler cgi-script .cgi
</IfModule>
${phpBlock}

DocumentRoot ${q(webRoot)}
<Directory ${q(webRoot)}>
  Options +Indexes +FollowSymLinks -MultiViews
  AllowOverride All
  Require all granted
  DirectoryIndex index.html index.php index.htm
</Directory>

<IfModule dir_module>
  DirectoryIndex index.html index.php index.htm
</IfModule>

<Files ".ht*">
  Require all denied
</Files>

<IfModule proxy_fcgi_module>
  ProxyTimeout 300
</IfModule>

<IfModule alias_module>
  ScriptAlias /cgi-bin/ ${q(toPosix(path.join(apache.dir, 'cgi-bin')) + '/')}
</IfModule>

# --- bundled phpMyAdmin -----------------------------------------------------
Alias /phpmyadmin ${q(toPosix(path.join(paths.bin, 'apps', 'phpMyAdmin')) + '/')}
<Directory ${q(toPosix(path.join(paths.bin, 'apps', 'phpMyAdmin')))}>
  Options +FollowSymLinks -Indexes
  AllowOverride All
  Require all granted
  DirectoryIndex index.php
</Directory>

# --- user sites -------------------------------------------------------------
IncludeOptional ${q(path.join(paths.apacheSites, '*.conf'))}
`
}

/**
 * Name-based vhosts make the FIRST vhost the default, so without this block
 * http://localhost would land inside whichever project sorts first. It is
 * written as 00-default.conf so it is always included before the sites.
 */
function apacheDefault ({ ports, webRoot, ssl, certFile, keyFile }) {
  const http = `# localhost catch-all (generated)
<VirtualHost *:${ports.http}>
  ServerName localhost
  ServerAlias 127.0.0.1 ::1
  DocumentRoot "${toPosix(webRoot)}"
  <Directory "${toPosix(webRoot)}">
    Options +Indexes +FollowSymLinks -MultiViews
    AllowOverride All
    Require all granted
  </Directory>
  DirectoryIndex index.html index.php index.htm
</VirtualHost>`
  if (!ssl) return http + '\r\n'
  return http + `

<VirtualHost *:${ports.https}>
  ServerName localhost
  ServerAlias 127.0.0.1 ::1
  DocumentRoot "${toPosix(webRoot)}"
  <Directory "${toPosix(webRoot)}">
    Options +Indexes +FollowSymLinks -MultiViews
    AllowOverride All
    Require all granted
  </Directory>
  DirectoryIndex index.html index.php index.htm
  SSLEngine on
  SSLCertificateFile "${toPosix(certFile)}"
  SSLCertificateKeyFile "${toPosix(keyFile)}"
</VirtualHost>`
}

function apacheVhost (site, { ssl, ports, phpPort, certFile, keyFile, certName, phpMode }) {
  const docroot = toPosix(site.docroot)
  const rewrite = site.framework === 'wordpress'
    ? `\n  <IfModule mod_rewrite_module>\n    RewriteEngine On\n    RewriteBase /\n    RewriteRule ^index\\.php$ - [L]\n    RewriteCond %{REQUEST_FILENAME} !-f\n    RewriteCond %{REQUEST_FILENAME} !-d\n    RewriteRule . /index.php [L]\n  </IfModule>\n`
    : ''
  const phpBlock = phpMode === 'module'
    ? ''
    : `\n  <IfModule proxy_fcgi_module>\n    <FilesMatch "\\.php$">\n      SetHandler "proxy:fcgi://127.0.0.1:${phpPort}/"\n    </FilesMatch>\n  </IfModule>\n`
  const block = (port, sslPart) => `<VirtualHost *:${port}>
  ServerName ${site.domain}
${site.aliases.map((a) => `  ServerAlias ${a}`).join('\n')}
  DocumentRoot "${docroot}"
  <Directory "${docroot}">
    Options +Indexes +FollowSymLinks -MultiViews
    AllowOverride All
    Require all granted
  </Directory>
${phpBlock}${rewrite}${sslPart}
  ErrorLog "${toPosix(path.join(paths.logs, `${site.name}-error.log`))}"
  CustomLog "${toPosix(path.join(paths.logs, `${site.name}-access.log`))}" combined
</VirtualHost>
`
  let out = `# site: ${site.name} (generated)\n` + block(ports.http, '')
  if (ssl) {
    out += '\n' + block(ports.https, `  SSLEngine on\n  SSLCertificateFile "${toPosix(certFile)}"\n  SSLCertificateKeyFile "${toPosix(keyFile)}"\n`)
  }
  return out
}
/* ------------------------------------------------------------------- Nginx */

function nginxConf ({ ports, ssl, webRoot, lan }) {
  const bind = lan ? '' : '127.0.0.1:'
  return `# Local Server 7 — generated ${new Date().toISOString()}
worker_processes 1;
error_log "${toPosix(path.join(paths.logs, 'nginx_error.log'))}" warn;
pid "${toPosix(path.join(paths.logs, 'nginx.pid'))}";

events {
  worker_connections 1024;
}

http {
  include "${toPosix(path.join(paths.etc, 'nginx', 'mime.types'))}";
  default_type application/octet-stream;
  charset utf-8;
  sendfile on;
  tcp_nopush on;
  keepalive_timeout 65;
  client_max_body_size ${'128m'};
  server_tokens off;
  access_log "${toPosix(path.join(paths.logs, 'nginx_access.log'))}";
  fastcgi_read_timeout 300;
  fastcgi_buffers 16 16k;
  fastcgi_buffer_size 32k;

  server {
    listen ${bind}${ports.http};
    server_name localhost;
    root "${toPosix(webRoot)}";
    index index.html index.php index.htm;
    location / { try_files $uri $uri/ /index.php?$query_string; }
    include "${toPosix(path.join(paths.etc, 'nginx', 'php-location.conf'))}";
  }
${ssl ? `
  server {
    listen ${bind}${ports.https} ssl;
    server_name localhost;
    ssl_certificate "${toPosix(paths.certFile)}";
    ssl_certificate_key "${toPosix(paths.keyFile)}";
    root "${toPosix(webRoot)}";
    index index.html index.php index.htm;
    location / { try_files $uri $uri/ /index.php?$query_string; }
    include "${toPosix(path.join(paths.etc, 'nginx', 'php-location.conf'))}";
  }
` : ''}
  include "${toPosix(path.join(paths.nginxSites, '*.conf'))}";
}
`
}

function nginxPhpLocation ({ phpPort }) {
  return `location ~ \\.php$ {
  try_files $uri =404;
  fastcgi_pass 127.0.0.1:${phpPort};
  fastcgi_index index.php;
  fastcgi_param SCRIPT_FILENAME $document_root$fastcgi_script_name;
  include "${toPosix(path.join(paths.etc, 'nginx', 'fastcgi_params'))}";
}
`
}

function nginxVhost (site, { ssl, ports, certFile, keyFile, lan }) {
  const bind = lan ? '' : '127.0.0.1:'
  const root = toPosix(site.docroot)
  const base = `  root "${root}";
  index index.html index.php index.htm;
  charset utf-8;
  ${site.framework === 'wordpress' ? 'location / { try_files $uri $uri/ /index.php?$query_string; }' : 'location / { try_files $uri $uri/ /index.php?$query_string; }'}
  include "${toPosix(path.join(paths.etc, 'nginx', 'php-location.conf'))}";
  location ~ /\\.(?!well-known).* { deny all; }
  access_log "${toPosix(path.join(paths.logs, `${site.name}-access.log`))}";
  error_log "${toPosix(path.join(paths.logs, `${site.name}-error.log`))}" warn;
`
  let out = `# site: ${site.name} (generated)\nserver {\n  listen ${bind}${ports.http};\n  server_name ${[site.domain, ...site.aliases].join(' ')};\n${base}}\n`
  if (ssl) {
    out += `\nserver {\n  listen ${bind}${ports.https} ssl;\n  server_name ${[site.domain, ...site.aliases].join(' ')};\n  ssl_certificate "${toPosix(certFile)}";\n  ssl_certificate_key "${toPosix(keyFile)}";\n  ssl_protocols TLSv1.2 TLSv1.3;\n${base}}\n`
  }
  return out
}

/* ------------------------------------------------------------------- MySQL */

function majorMinor (version) {
  const [a, b] = String(version || '0.0').split('.').map(Number)
  return [a || 0, b || 0]
}

/** 8.0.30 and 8.4+ replaced innodb_log_file_size with innodb_redo_log_capacity. */
function usesRedoCapacity (version) {
  const [maj, min, patch] = String(version || '0.0.0').split('.').map((v) => Number(v) || 0)
  if (maj > 8) return true
  if (maj === 8 && min > 0) return true
  return maj === 8 && min === 0 && patch >= 30
}

function myIni ({ mysql, port, datadir }) {
  const [maj, min] = majorMinor(mysql.version)
  const share = toPosix(path.join(mysql.dir, 'share'))
  const hasMessages = fs.existsSync(path.join(mysql.dir, 'share', 'english', 'errmsg.sys'))
  // innodb_log_file_size was removed in MySQL 9; 8.0.30+ prefers the capacity knob.
  const redo = usesRedoCapacity(mysql.version) ? 'innodb_redo_log_capacity=256M' : 'innodb_log_file_size=64M'
  return `# Local Server 7 — generated ${new Date().toISOString()}
# MySQL ${mysql.version}
[mysqld]
basedir=${toPosix(mysql.dir)}
datadir=${toPosix(datadir || paths.mysqlData)}
port=${port}
bind-address=127.0.0.1
max_connections=200
max_allowed_packet=256M
character-set-server=utf8mb4
collation-server=utf8mb4_unicode_ci
default-storage-engine=InnoDB
innodb_buffer_pool_size=256M
${redo}
innodb_flush_log_at_trx_commit=2
innodb_file_per_table=1
sql_mode=STRICT_TRANS_TABLES,NO_ZERO_IN_DATE,NO_ZERO_DATE,ERROR_FOR_DIVISION_BY_ZERO,NO_ENGINE_SUBSTITUTION
log_error_verbosity=2
log-error=${toPosix(path.join(paths.logs, 'mysql_error.log'))}
slow_query_log=0
lower_case_table_names=1
${hasMessages ? `lc-messages-dir=${share}` : ''}
mysqlx=0

[client]
port=${port}
host=127.0.0.1
default-character-set=utf8mb4

[mysql]
default-character-set=utf8mb4

[mysqldump]
max_allowed_packet=256M
`
}

module.exports = {
  apacheDefault,
  apacheConf,
  apacheVhost,
  nginxConf,
  nginxVhost,
  nginxPhpLocation,
  myIni,
  writeFile,
}

/* Ensure nginx support files exist (mime.types / fastcgi_params come from the
   nginx distribution; we copy them into etc so generated configs stay inside
   the portable tree). */
function syncNginxSupport (nginxRuntime) {
  const src = path.join(nginxRuntime.dir, 'conf')
  for (const name of ['mime.types', 'fastcgi_params', 'fastcgi.conf', 'scgi_params', 'uwsgi_params']) {
    const from = path.join(src, name)
    const to = path.join(paths.etc, 'nginx', name)
    try {
      if (fs.existsSync(from) && !fs.existsSync(to)) fs.copyFileSync(from, to)
    } catch {}
  }
}
module.exports.syncNginxSupport = syncNginxSupport
module.exports.discovery = discovery

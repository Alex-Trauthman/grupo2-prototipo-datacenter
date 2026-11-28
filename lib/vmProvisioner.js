'use strict';

const { spawn, execFileSync } = require('child_process');
const EventEmitter = require('events');
const fs = require('fs');
const path = require('path');

const BASE_IMAGE_PATH = path.join(__dirname, '..', 'images', 'debian-12-genericcloud-amd64.qcow2');

const STACKS = {
  nginx: {
    id: 'nginx',
    label: 'Nginx (Servidor Web)',
    packages: ['nginx'],
    service: 'nginx',
    usesPhp: false,
  },
  'php-nginx': {
    id: 'php-nginx',
    label: 'PHP 8.2 + Nginx',
    packages: ['nginx', 'php-fpm'],
    service: 'nginx',
    usesPhp: true,
  },
  apache: {
    id: 'apache',
    label: 'Apache HTTP Server',
    packages: ['apache2'],
    service: 'apache2',
    usesPhp: false,
  },
  mariadb: {
    id: 'mariadb',
    label: 'MariaDB + Painel Nginx',
    packages: ['mariadb-server', 'nginx'],
    service: 'nginx',
    extraService: 'mariadb',
    usesPhp: false,
  },
};

const REFERENCE_HYPERVISORS = {
  vsphere: 'VMware vSphere (ESXi + vCenter)',
  hyperv: 'Microsoft Hyper-V (SCVMM)',
  proxmox: 'Proxmox VE (KVM)',
};

function checkTool(bin, args = ['--version']) {
  try {
    const out = execFileSync(bin, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    return { ok: true, bin, version: out.trim().split('\n')[0] };
  } catch {
    return { ok: false, bin: null, version: null };
  }
}

function findFirstTool(candidates) {
  for (const [bin, args] of candidates) {
    const res = checkTool(bin, args);
    if (res.ok) return res;
  }
  return { ok: false, bin: null, version: null };
}

function detectAccelerator() {
  if (process.platform === 'linux') {
    try {
      fs.accessSync('/dev/kvm', fs.constants.R_OK | fs.constants.W_OK);
      return { mode: 'kvm', flags: '-enable-kvm -cpu host', label: 'KVM (/dev/kvm)' };
    } catch {
      return { mode: 'tcg', flags: '-accel tcg -cpu max', label: 'TCG (emulação software — sem /dev/kvm)' };
    }
  }
  if (process.platform === 'darwin' && process.arch === 'x64') {
    return { mode: 'hvf', flags: '-accel hvf -cpu host', label: 'macOS Hypervisor.framework (HVF)' };
  }
  return { mode: 'tcg', flags: '-accel tcg -cpu max', label: 'TCG (emulação software)' };
}

const LOCAL_TERRAFORM_PATH = path.join(__dirname, '..', 'bin', 'terraform');

function getIacCandidates() {
  const list = [];
  if (fs.existsSync(LOCAL_TERRAFORM_PATH)) {
    list.push([LOCAL_TERRAFORM_PATH, ['version']]);
  }
  list.push(['terraform', ['version']]);
  list.push(['tofu', ['version']]);
  return list;
}

function getEnvironmentStatus() {
  const iac = findFirstTool(getIacCandidates());
  const isoTool = findFirstTool([
    ['xorrisofs', ['--version']],
    ['genisoimage', ['--version']],
    ['mkisofs', ['--version']],
    ['hdiutil', ['info']],
  ]);
  const accel = detectAccelerator();

  return {
    baseImageReady: fs.existsSync(BASE_IMAGE_PATH),
    baseImagePath: BASE_IMAGE_PATH,
    kvmAvailable: accel.mode === 'kvm' || accel.mode === 'hvf',
    accelerator: accel,
    qemu: checkTool('qemu-system-x86_64', ['--version']),
    tofu: iac,
    ansible: checkTool('ansible-playbook', ['--version']),
    xorriso: isoTool,
  };
}

function generateSshKey(vmDir, hostname) {
  const keyPath = path.join(vmDir, `${hostname}.pem`);
  const pubPath = `${keyPath}.pub`;
  if (fs.existsSync(keyPath)) fs.unlinkSync(keyPath);
  if (fs.existsSync(pubPath)) fs.unlinkSync(pubPath);

  execFileSync('ssh-keygen', ['-t', 'ed25519', '-N', '', '-C', `devops@${hostname}`, '-f', keyPath], {
    stdio: 'ignore',
  });
  fs.chmodSync(keyPath, 0o600);

  return {
    keyPath,
    keyFile: `${hostname}.pem`,
    publicKey: fs.readFileSync(pubPath, 'utf8').trim(),
  };
}

function buildCloudInitIso(vmDir, { requestId, hostname, publicKey }) {
  const userData = `#cloud-config
hostname: ${hostname}
fqdn: ${hostname}.corp.local
manage_etc_hosts: true
users:
  - name: devops
    groups: [sudo]
    shell: /bin/bash
    sudo: ALL=(ALL) NOPASSWD:ALL
    lock_passwd: false
    ssh_authorized_keys:
      - ${publicKey}
ssh_pwauth: false
package_update: false
`;

  const metaData = `instance-id: ${requestId}-${hostname}
local-hostname: ${hostname}
`;

  const userDataPath = path.join(vmDir, 'user-data');
  const metaDataPath = path.join(vmDir, 'meta-data');
  const seedIsoPath = path.join(vmDir, 'seed.iso');

  fs.writeFileSync(userDataPath, userData, 'utf8');
  fs.writeFileSync(metaDataPath, metaData, 'utf8');

  const isoTool = findFirstTool([
    ['xorrisofs', ['--version']],
    ['genisoimage', ['--version']],
    ['mkisofs', ['--version']],
    ['hdiutil', ['info']],
  ]);
  if (!isoTool.ok) {
    throw new Error('Nenhuma ferramenta ISO encontrada (instale xorriso, genisoimage ou mkisofs).');
  }

  if (isoTool.bin === 'hdiutil') {
    const tmpDir = path.join(vmDir, 'cidata-src');
    fs.mkdirSync(tmpDir, { recursive: true });
    fs.copyFileSync(userDataPath, path.join(tmpDir, 'user-data'));
    fs.copyFileSync(metaDataPath, path.join(tmpDir, 'meta-data'));
    if (fs.existsSync(seedIsoPath)) fs.unlinkSync(seedIsoPath);
    execFileSync(
      'hdiutil',
      ['makehybrid', '-o', seedIsoPath, '-hfs', '-joliet', '-iso', '-default-volume-name', 'cidata', tmpDir],
      { stdio: 'ignore' }
    );
    fs.rmSync(tmpDir, { recursive: true, force: true });
  } else {
    execFileSync(
      isoTool.bin,
      ['-output', seedIsoPath, '-volid', 'cidata', '-joliet', '-rock', userDataPath, metaDataPath],
      { stdio: 'ignore' }
    );
  }

  return { userData, metaData, seedIsoPath };
}

function buildExecutableTerraform({ vmDir, requestId, hostname, vcpus, ramMb, sshPort, httpPort, stackLabel }) {
  const diskPath = path.join(vmDir, 'disk.qcow2');
  const seedIsoPath = path.join(vmDir, 'seed.iso');
  const pidPath = path.join(vmDir, 'qemu.pid');
  const consoleLogPath = path.join(vmDir, 'console.log');
  const resName = hostname.replace(/[^a-zA-Z0-9_]/g, '_');
  const accel = detectAccelerator();

  return `# Provisionamento Real — HashiCorp Terraform + QEMU (${accel.label}) + Cloud-init (Grupo 02)
terraform {
  required_version = ">= 1.4.0"
}

resource "terraform_data" "vm_${resName}" {
  triggers_replace = [
    "${requestId}",
    "${hostname}",
    "${vcpus}",
    "${ramMb}",
    "${sshPort}",
    "${httpPort}"
  ]

  input = {
    request_id = "${requestId}"
    hostname   = "${hostname}"
    vcpus      = ${vcpus}
    ram_mb     = ${ramMb}
    ssh_port   = ${sshPort}
    http_port  = ${httpPort}
    stack      = "${stackLabel}"
    disk_path  = "${diskPath}"
    pid_path   = "${pidPath}"
  }

  provisioner "local-exec" {
    command = <<EOT
set -euo pipefail
qemu-img create -f qcow2 -F qcow2 -b "${BASE_IMAGE_PATH}" "${diskPath}" 10G
qemu-system-x86_64 \
  ${accel.flags} \
  -m ${ramMb} \
  -smp ${vcpus} \
  -drive file="${diskPath}",format=qcow2,if=virtio \
  -drive file="${seedIsoPath}",format=raw,if=virtio \
  -netdev user,id=net0,hostfwd=tcp:127.0.0.1:${sshPort}-:22,hostfwd=tcp:127.0.0.1:${httpPort}-:80 \
  -device virtio-net-pci,netdev=net0 \
  -display none \
  -daemonize \
  -pidfile "${pidPath}" \
  -serial file:"${consoleLogPath}"
echo "VM ${hostname} iniciada (${accel.label} | PID $(cat "${pidPath}")) | SSH: 127.0.0.1:${sshPort} | HTTP: 127.0.0.1:${httpPort}"
EOT
  }

  provisioner "local-exec" {
    when    = destroy
    command = <<EOT
if [ -f "${pidPath}" ]; then
  PID=$(cat "${pidPath}")
  kill "$PID" 2>/dev/null || true
  for i in 1 2 3 4 5; do
    kill -0 "$PID" 2>/dev/null || break
    sleep 1
  done
  kill -9 "$PID" 2>/dev/null || true
fi
rm -f "${diskPath}" "${seedIsoPath}" "${pidPath}" "${consoleLogPath}"
echo "VM ${hostname} desligada e disco removido via terraform destroy."
EOT
  }
}

output "vm_access" {
  value = {
    hostname  = "${hostname}"
    ssh       = "ssh -i ${path.join(vmDir, `${hostname}.pem`)} -p ${sshPort} devops@127.0.0.1"
    http_url  = "http://127.0.0.1:${httpPort}"
  }
}
`;
}

function buildCorporateTerraformReference({ hostname, vcpus, ramMb, referenceHypervisor }) {
  const resName = hostname.replace(/[^a-zA-Z0-9_]/g, '_');
  if (referenceHypervisor === 'hyperv') {
    return `# Equivalente Corporativo — Microsoft Hyper-V (Produção)
resource "hyperv_machine_instance" "${resName}" {
  name                 = "${hostname}"
  generation           = 2
  processor_count      = ${vcpus}
  memory_startup_bytes = ${ramMb * 1024 * 1024}
  state                = "Running"
  network_adaptors {
    name        = "eth0"
    switch_name = "vSwitch-Corporativo"
  }
}
`;
  }
  if (referenceHypervisor === 'proxmox') {
    return `# Equivalente Corporativo — Proxmox VE / KVM (Produção)
resource "proxmox_virtual_environment_vm" "${resName}" {
  name      = "${hostname}"
  node_name = "pve-node-01"
  clone { vm_id = 9000 }
  cpu    { cores = ${vcpus} }
  memory { dedicated = ${ramMb} }
  network_device { bridge = "vmbr0" }
}
`;
  }
  return `# Equivalente Corporativo — VMware vSphere (Produção)
resource "vsphere_virtual_machine" "${resName}" {
  name             = "${hostname}"
  num_cpus         = ${vcpus}
  memory           = ${ramMb}
  resource_pool_id = data.vsphere_compute_cluster.dc.resource_pool_id
  datastore_id     = data.vsphere_datastore.san.id
  clone {
    template_uuid = data.vsphere_virtual_machine.debian12_tpl.id
  }
}
`;
}

function buildAnsibleFiles(vmDir, { hostname, sshPort, keyPath, stackId }) {
  const stack = STACKS[stackId] || STACKS.nginx;
  const inventoryPath = path.join(vmDir, 'inventory.ini');
  const playbookPath = path.join(vmDir, 'site.yml');

  const inventory = `[servidores]
${hostname} ansible_host=127.0.0.1 ansible_port=${sshPort} ansible_user=devops ansible_ssh_private_key_file=${keyPath} ansible_ssh_common_args='-o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null'
`;

  const pkgYaml = stack.packages.map((p) => `          - ${p}`).join('\n');

  const htmlContent = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8">
  <title>{{ ansible_hostname }} — Provisionado Automaticamente</title>
  <style>
    body { font-family: system-ui, sans-serif; background: #f8fafc; color: #0f172a; margin: 0; padding: 48px 20px; }
    .box { max-width: 620px; margin: 0 auto; background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 28px 32px; }
    .badge { display: inline-block; background: #dcfce7; color: #166534; font-weight: 700; font-size: 12px; padding: 4px 10px; border-radius: 999px; }
    h1 { margin: 12px 0 6px; font-size: 24px; }
    p { color: #475569; margin: 0 0 20px; }
    table { width: 100%; border-collapse: collapse; font-size: 14px; }
    td { padding: 9px 0; border-bottom: 1px solid #f1f5f9; }
    td:first-child { color: #64748b; width: 42%; }
    td:last-child { font-weight: 600; font-family: monospace; }
  </style>
</head>
<body>
  <div class="box">
    <span class="badge">ONLINE • VM REAL PROVISIONADA VIA IaC</span>
    <h1>{{ ansible_hostname }}</h1>
    <p>Servidor Linux criado automaticamente com Terraform, KVM, Cloud-init e Ansible (Grupo 02 — UNITINS).</p>
    <table>
      <tr><td>Sistema Operacional</td><td>{{ ansible_distribution }} {{ ansible_distribution_version }}</td></tr>
      <tr><td>Kernel</td><td>{{ ansible_kernel }}</td></tr>
      <tr><td>Stack Instalada</td><td>${stack.label}</td></tr>
      <tr><td>Processamento</td><td>{{ ansible_processor_vcpus }} vCPU(s)</td></tr>
      <tr><td>Memória RAM</td><td>{{ ansible_memtotal_mb }} MB</td></tr>
      <tr><td>Configurado em</td><td>{{ ansible_date_time.iso8601 }}</td></tr>
    </table>
  </div>
</body>
</html>`;

  const extraTasks = [];
  if (stack.usesPhp) {
    extraTasks.push(`
    - name: Configurar Nginx para processar PHP-FPM
      ansible.builtin.copy:
        dest: /etc/nginx/sites-available/default
        content: |
          server {
              listen 80 default_server;
              root /var/www/html;
              index index.php index.html;
              location ~ \\.php$ {
                  include snippets/fastcgi-php.conf;
                  fastcgi_pass unix:/run/php/php8.2-fpm.sock;
              }
          }
      notify: Reiniciar Nginx

    - name: Publicar pagina PHP dinamica com dados reais da VM
      ansible.builtin.copy:
        dest: /var/www/html/index.php
        content: |
          <?php $phpv = phpversion(); $host = gethostname(); $up = trim(shell_exec("uptime -p")); ?>
          <!DOCTYPE html><html lang="pt-BR"><head><meta charset="UTF-8"><title><?php echo $host; ?></title>
          <style>body{font-family:system-ui,sans-serif;background:#f8fafc;padding:48px 20px;color:#0f172a}.box{max-width:600px;margin:0 auto;background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:28px}.badge{background:#dcfce7;color:#166534;padding:4px 10px;border-radius:999px;font-size:12px;font-weight:700}</style>
          </head><body><div class="box"><span class="badge">ONLINE • PHP + NGINX EM VM REAL</span>
          <h1><?php echo htmlspecialchars($host); ?></h1>
          <p><strong>PHP:</strong> <?php echo $phpv; ?> | <strong>Uptime:</strong> <?php echo htmlspecialchars($up); ?></p>
          <p>Provisionado automaticamente via Terraform + KVM + Cloud-init + Ansible (Grupo 02).</p></div></body></html>`);
  }

  if (stack.extraService) {
    extraTasks.push(`
    - name: Garantir servico ${stack.extraService} ativo
      ansible.builtin.systemd:
        name: ${stack.extraService}
        state: started
        enabled: true`);
  }

  const playbook = `---
- name: Provisionamento Automatico de Servidor — Grupo 02
  hosts: servidores
  become: true
  tasks:
    - name: Instalar pacotes da stack (${stack.label})
      ansible.builtin.apt:
        name:
${pkgYaml}
        state: present
        update_cache: true
      environment:
        DEBIAN_FRONTEND: noninteractive

    - name: Publicar pagina de status com fatos reais coletados da VM
      ansible.builtin.copy:
        dest: /var/www/html/index.html
        content: |
${htmlContent
  .split('\n')
  .map((l) => `          ${l}`)
  .join('\n')}
${extraTasks.join('\n')}

    - name: Garantir servico ${stack.service} ativo e habilitado
      ansible.builtin.systemd:
        name: ${stack.service}
        state: started
        enabled: true

  handlers:
    - name: Reiniciar Nginx
      ansible.builtin.systemd:
        name: nginx
        state: restarted
`;

  fs.writeFileSync(inventoryPath, inventory, 'utf8');
  fs.writeFileSync(playbookPath, playbook, 'utf8');

  return { inventory, playbook, inventoryPath, playbookPath };
}

function streamCommand(cmd, args, cwd, envExtra, onLine) {
  return new Promise((resolve, reject) => {
    const proc = spawn(cmd, args, {
      cwd,
      env: { ...process.env, ...envExtra },
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let buf = '';
    const flush = (chunk) => {
      buf += chunk.toString('utf8');
      const lines = buf.split('\n');
      buf = lines.pop();
      for (const line of lines) {
        const clean = line.replace(/\r/g, '').trimEnd();
        if (clean) onLine(clean);
      }
    };

    proc.stdout.on('data', flush);
    proc.stderr.on('data', flush);
    proc.on('error', reject);
    proc.on('close', (code) => {
      if (buf.trim()) onLine(buf.trim());
      if (code === 0) resolve();
      else reject(new Error(`${cmd} ${args.join(' ')} falhou com código ${code}`));
    });
  });
}

function waitForSsh({ keyPath, sshPort }, onLine, timeoutMs = 95000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    let attempt = 0;

    const tryOnce = () => {
      attempt += 1;
      const elapsed = Math.floor((Date.now() - start) / 1000);
      if (Date.now() - start > timeoutMs) {
        return reject(new Error('Tempo esgotado aguardando boot e SSH da VM via Cloud-init.'));
      }

      const proc = spawn(
        'ssh',
        [
          '-i',
          keyPath,
          '-p',
          String(sshPort),
          '-o',
          'BatchMode=yes',
          '-o',
          'StrictHostKeyChecking=no',
          '-o',
          'UserKnownHostsFile=/dev/null',
          '-o',
          'ConnectTimeout=3',
          'devops@127.0.0.1',
          'echo "SSH_READY:$(hostname):$(uname -r)"',
        ],
        { stdio: ['ignore', 'pipe', 'pipe'] }
      );

      let out = '';
      proc.stdout.on('data', (d) => (out += d.toString()));
      proc.on('close', (code) => {
        if (code === 0 && out.includes('SSH_READY:')) {
          const info = out.trim().split('SSH_READY:')[1];
          onLine(`[SSH] Conectado na VM real em ${elapsed}s (${info})`);
          return resolve(info);
        }
        if (attempt % 3 === 1) {
          onLine(`[BOOT] Aguardando kernel + Cloud-init subir SSH na porta ${sshPort} (${elapsed}s)...`);
        }
        setTimeout(tryOnce, 2000);
      });
    };

    tryOnce();
  });
}

function startProvisioningJob({ generatedRoot, requestId, hostname, stackId, vcpus, ramMb, sshPort, httpPort, referenceHypervisor }) {
  const emitter = new EventEmitter();
  const vmDir = path.join(generatedRoot, requestId);
  const tfDir = path.join(vmDir, 'tf-exec');
  // Garante estado limpo para que o Terraform sempre execute o create (nunca update in-place fantasma)
  fs.rmSync(vmDir, { recursive: true, force: true });
  fs.mkdirSync(tfDir, { recursive: true });

  const stack = STACKS[stackId] || STACKS.nginx;
  const logs = [];
  const startMs = Date.now();

  const emitLog = (text, kind = 'info') => {
    const sec = ((Date.now() - startMs) / 1000).toFixed(1).padStart(5, ' ');
    const entry = { sec, text, kind };
    logs.push(entry);
    emitter.emit('log', entry);
  };

  const run = async () => {
    try {
      if (!fs.existsSync(BASE_IMAGE_PATH)) {
        throw new Error(`Golden Image não encontrada em ${BASE_IMAGE_PATH}`);
      }

      emitLog(`[1/5] Gerando par de chaves SSH Ed25519 para ${hostname}...`);
      const ssh = generateSshKey(vmDir, hostname);

      emitLog(`[2/5] Montando disco seed.iso do Cloud-init (usuário devops + chave pública)...`);
      const cloudInit = buildCloudInitIso(vmDir, { requestId, hostname, publicKey: ssh.publicKey });

      const execTf = buildExecutableTerraform({
        vmDir,
        requestId,
        hostname,
        vcpus,
        ramMb,
        sshPort,
        httpPort,
        stackLabel: stack.label,
      });
      const corpTf = buildCorporateTerraformReference({ hostname, vcpus, ramMb, referenceHypervisor });
      fs.writeFileSync(path.join(tfDir, 'main.tf'), execTf, 'utf8');
      fs.writeFileSync(path.join(vmDir, 'corporate-main.tf'), corpTf, 'utf8');

      const iac = findFirstTool(getIacCandidates());
      if (!iac.ok) {
        throw new Error('Terraform não encontrado no PATH nem em ./bin/terraform.');
      }
      const iacName = path.basename(iac.bin);

      emitLog(`[3/5] Executando ${iacName} real (${iacName} init && ${iacName} apply) — clonando Golden Image e ligando VM...`);
      await streamCommand(iac.bin, ['init', '-no-color', '-input=false'], tfDir, {}, (line) => {
        if (line.includes('initialized') || line.includes('Error')) emitLog(`  [${iacName}] ${line}`);
      });
      await streamCommand(iac.bin, ['apply', '-auto-approve', '-no-color', '-input=false'], tfDir, {}, (line) => {
        emitLog(`  [${iacName}] ${line}`);
      });

      const accel = detectAccelerator();
      const sshTimeout = accel.mode === 'tcg' ? 180000 : 95000;
      emitLog(`[4/5] VM ligada (${accel.label})! Aguardando boot do Debian 12 e inicialização SSH (Cloud-init)...`);
      await waitForSsh({ keyPath: ssh.keyPath, sshPort }, (msg) => emitLog(msg), sshTimeout);

      emitLog(`[5/5] Executando Ansible real via SSH — instalando ${stack.label} e publicando página de status...`);
      const ansibleFiles = buildAnsibleFiles(vmDir, {
        hostname,
        sshPort,
        keyPath: ssh.keyPath,
        stackId: stack.id,
      });

      await streamCommand(
        'ansible-playbook',
        ['-i', ansibleFiles.inventoryPath, ansibleFiles.playbookPath],
        vmDir,
        { ANSIBLE_HOST_KEY_CHECKING: 'False', ANSIBLE_FORCE_COLOR: '0' },
        (line) => {
          if (line.startsWith('TASK') || line.startsWith('changed:') || line.startsWith('ok:') || line.includes('failed=')) {
            emitLog(`  [ansible] ${line}`);
          }
        }
      );

      const elapsedSec = ((Date.now() - startMs) / 1000).toFixed(1);
      const tfstatePath = path.join(tfDir, 'terraform.tfstate');
      const tfstate = fs.existsSync(tfstatePath) ? fs.readFileSync(tfstatePath, 'utf8') : '';

      emitLog(`[PRONTO] Servidor ${hostname} online em ${elapsedSec}s! SSH e HTTP prontos para uso.`, 'success');

      emitter.emit('done', {
        ok: true,
        elapsedSec,
        sshCommand: `ssh -i ${ssh.keyPath} -p ${sshPort} -o StrictHostKeyChecking=no devops@127.0.0.1`,
        httpUrl: `http://127.0.0.1:${httpPort}`,
        keyFile: ssh.keyFile,
        keyPath: ssh.keyPath,
        files: {
          'main.tf': execTf,
          'corporate-main.tf': corpTf,
          'terraform.tfstate': tfstate,
          'cloud-init.yaml': cloudInit.userData,
          'site.yml': ansibleFiles.playbook,
        },
      });
    } catch (err) {
      emitLog(`[ERRO] ${err.message}`, 'error');
      emitter.emit('done', { ok: false, error: err.message });
    }
  };

  setImmediate(run);
  return { emitter, logs };
}

async function destroyVmReal(vmDir) {
  const tfDir = path.join(vmDir, 'tf-exec');
  const iac = findFirstTool(getIacCandidates());
  if (!iac.ok) {
    throw new Error('Terraform não encontrado para destruir a VM.');
  }
  const lines = [];
  const startMs = Date.now();
  await streamCommand(iac.bin, ['destroy', '-auto-approve', '-no-color', '-input=false'], tfDir, {}, (l) => {
    lines.push(l);
  });
  return {
    elapsedSec: ((Date.now() - startMs) / 1000).toFixed(1),
    output: lines.join('\n'),
  };
}

module.exports = {
  STACKS,
  REFERENCE_HYPERVISORS,
  getEnvironmentStatus,
  startProvisioningJob,
  destroyVmReal,
};

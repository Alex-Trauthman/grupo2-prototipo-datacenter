'use strict';

let activeVmRecord = null;
let timerHandle = null;
let activeEventSource = null;

const $ = (id) => document.getElementById(id);

function setView(name) {
  document.querySelectorAll('.seg-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.view === name);
  });
  $('view-antes').classList.toggle('hidden', name !== 'antes');
  $('view-depois').classList.toggle('hidden', name !== 'depois');
}

async function api(url, opts = {}) {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json' },
    ...opts,
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Erro na API');
  return data;
}

function appendLog(entry) {
  const term = $('console-output');
  const div = document.createElement('div');
  const cls = entry.kind === 'success' ? 'term-ok' : entry.kind === 'error' ? 'term-err' : '';
  div.innerHTML = `<span class="term-sec">[${entry.sec}s]</span><span class="${cls}"></span>`;
  div.querySelector('span:last-child').textContent = entry.text;
  term.appendChild(div);
  term.scrollTop = term.scrollHeight;
}

function showCodeTab(vm, filename) {
  document.querySelectorAll('.code-tab').forEach((t) => {
    t.classList.toggle('active', t.dataset.file === filename);
  });
  $('code-content').textContent = (vm.files && vm.files[filename]) || '';
}

function showAccessPanel(vm) {
  activeVmRecord = vm;
  $('access-panel').classList.remove('hidden');
  $('access-host').textContent = `${vm.hostname} (${vm.stackLabel})`;
  $('access-time').textContent = `Pronto em ${vm.elapsedSec}s`;
  $('access-http').href = vm.httpUrl;
  $('access-http').textContent = `Abrir ${vm.httpUrl} ↗`;
  $('access-pem').href = `/api/download/${vm.id}/${vm.keyFile}`;
  $('access-ssh').textContent = vm.sshCommand;
  $('last-elapsed').textContent = `${vm.elapsedSec}s`;
  showCodeTab(vm, 'main.tf');
}

function renderLegacy(queue) {
  $('legacy-count').textContent = `${queue.length} chamados`;
  const list = $('legacy-list');
  list.innerHTML = '';

  queue.forEach((t, idx) => {
    const item = document.createElement('div');
    item.className = `list-item ${t.isServer ? 'highlight' : ''}`;
    item.innerHTML = `
      <div>
        <div class="list-item-title">#${t.id} — ${t.title}</div>
        <div class="list-item-sub">${t.category} • ${t.requester} • Posição ${idx + 1}º • ${t.status}</div>
      </div>
      ${
        t.isServer
          ? `<button type="button" class="btn btn-sm btn-primary" data-transfer="${t.id}">Rodar no Automático →</button>`
          : `<span class="badge badge-neutral">${t.category}</span>`
      }
    `;
    list.appendChild(item);
  });

  list.querySelectorAll('[data-transfer]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const ticket = queue.find((x) => x.id === Number(btn.dataset.transfer));
      if (ticket && ticket.payload) {
        $('vm-host').value = ticket.payload.hostname;
        $('vm-stack').value = ticket.payload.stackId;
        $('vm-vcpu').value = String(ticket.payload.vcpus);
        $('vm-ram').value = String(ticket.payload.ramMb);
      }
      setView('depois');
    });
  });
}

function renderVms(vms) {
  const onlineCount = vms.filter((v) => v.status === 'ONLINE').length;
  $('vms-count').textContent = `${onlineCount} ativa(s)`;
  const wrap = $('vms-table-wrap');

  if (vms.length === 0) {
    wrap.innerHTML = '<div class="muted">Nenhuma VM ativa no momento. Provisione um servidor acima para iniciar.</div>';
    return;
  }

  const rows = vms
    .map((vm) => {
      const badge =
        vm.status === 'ONLINE'
          ? '<span class="badge badge-ok">Online</span>'
          : vm.status === 'ERRO'
            ? '<span class="badge badge-danger">Erro</span>'
            : '<span class="badge badge-neutral">Provisionando...</span>';

      return `
        <tr>
          <td><strong>${vm.hostname}</strong><div class="list-item-sub">${vm.id} • ${vm.vcpus} vCPU / ${vm.ramMb} MB</div></td>
          <td>${vm.stackLabel}</td>
          <td>${badge} ${vm.elapsedSec ? `<span class="list-item-sub">(${vm.elapsedSec}s)</span>` : ''}</td>
          <td>
            <div class="table-actions">
              ${
                vm.status === 'ONLINE'
                  ? `<a class="btn btn-sm btn-ok" href="${vm.httpUrl}" target="_blank" rel="noopener">HTTP ↗</a>
                     <button type="button" class="btn btn-sm btn-ghost" data-copy="${vm.id}">Copiar SSH</button>
                     <button type="button" class="btn btn-sm btn-ghost" data-inspect="${vm.id}">Detalhes</button>`
                  : ''
              }
              <button type="button" class="btn btn-sm btn-danger" data-destroy="${vm.id}" ${vm.status === 'PROVISIONANDO' ? 'disabled' : ''}>Destruir</button>
            </div>
          </td>
        </tr>
      `;
    })
    .join('');

  wrap.innerHTML = `
    <table class="vms-table">
      <thead>
        <tr>
          <th>Servidor</th>
          <th>Stack</th>
          <th>Status</th>
          <th>Ações</th>
        </tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>
  `;

  wrap.querySelectorAll('[data-copy]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const vm = vms.find((v) => v.id === btn.dataset.copy);
      if (vm && vm.sshCommand) {
        navigator.clipboard.writeText(vm.sshCommand);
        btn.textContent = 'Copiado!';
        setTimeout(() => (btn.textContent = 'Copiar SSH'), 1500);
      }
    });
  });

  wrap.querySelectorAll('[data-inspect]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const vm = vms.find((v) => v.id === btn.dataset.inspect);
      if (vm) showAccessPanel(vm);
    });
  });

  wrap.querySelectorAll('[data-destroy]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.destroy;
      btn.disabled = true;
      btn.textContent = 'Destruindo...';
      try {
        const res = await api(`/api/vms/${id}`, { method: 'DELETE' });
        appendLog({ sec: ' -- ', text: `[terraform destroy] VM ${res.hostname} desligada e removida em ${res.elapsedSec}s.`, kind: 'success' });
        if (activeVmRecord && activeVmRecord.id === id) {
          $('access-panel').classList.add('hidden');
          activeVmRecord = null;
        }
        await refreshState();
      } catch (err) {
        appendLog({ sec: ' -- ', text: `[ERRO destroy] ${err.message}`, kind: 'error' });
        btn.disabled = false;
        btn.textContent = 'Destruir';
      }
    });
  });
}

async function refreshState() {
  const data = await api('/api/state');
  const env = data.env;
  const allReady = env.baseImageReady && env.qemu.ok && env.tofu.ok && env.ansible.ok && env.xorriso.ok;
  const accelLabel = env.accelerator ? env.accelerator.label : 'QEMU';

  const iacLabel = env.tofu.version ? env.tofu.version.split(' ')[0] : 'Terraform';

  $('env-dot').className = `dot ${allReady ? 'ready' : 'warn'}`;
  $('env-subtitle').textContent = allReady
    ? `Grupo 02 • ${accelLabel} + ${iacLabel} + Cloud-init + Ansible prontos`
    : 'Grupo 02 • Faltam dependências (consulte o MANUAL.md e execute via ./start.sh)';

  renderLegacy(data.legacyQueue);
  renderVms(data.vms);
}

function attachStream(vmId) {
  if (activeEventSource) activeEventSource.close();
  if (timerHandle) clearInterval(timerHandle);

  const start = Date.now();
  $('console-timer').textContent = '00:00';
  timerHandle = setInterval(() => {
    const s = Math.floor((Date.now() - start) / 1000);
    const mm = String(Math.floor(s / 60)).padStart(2, '0');
    const ss = String(s % 60).padStart(2, '0');
    $('console-timer').textContent = `${mm}:${ss}`;
  }, 500);

  const es = new EventSource(`/api/jobs/${vmId}/stream`);
  activeEventSource = es;

  es.addEventListener('log', (e) => {
    appendLog(JSON.parse(e.data));
  });

  es.addEventListener('done', async (e) => {
    clearInterval(timerHandle);
    es.close();
    $('btn-provision').disabled = false;
    $('btn-provision').textContent = 'Provisionar VM Real';

    const { vm } = JSON.parse(e.data);
    await refreshState();
    if (vm.status === 'ONLINE') {
      $('console-title').textContent = `Provisionamento concluído — ${vm.hostname}`;
      showAccessPanel(vm);
    } else {
      $('console-title').textContent = `Falha no provisionamento — ${vm.hostname}`;
    }
  });
}

function init() {
  document.querySelectorAll('.seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => setView(btn.dataset.view));
  });
  $('btn-go-depois').addEventListener('click', () => setView('depois'));

  $('form-legacy').addEventListener('submit', async (e) => {
    e.preventDefault();
    const res = await api('/api/legacy/ticket', {
      method: 'POST',
      body: JSON.stringify({
        hostname: $('legacy-host').value,
        stackId: $('legacy-stack').value,
        vcpus: Number($('legacy-vcpu').value),
        ramMb: Number($('legacy-ram').value),
      }),
    });
    const fb = $('legacy-feedback');
    fb.classList.remove('hidden');
    fb.innerHTML = `Chamado <strong>#${res.ticket.id}</strong> entrou na <strong>${res.position}ª posição</strong> da fila única (previsão manual: 72 horas / 3 dias).`;
    await refreshState();
  });

  $('form-provision').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('btn-provision');
    btn.disabled = true;
    btn.textContent = 'Provisionando VM real...';

    $('console-output').innerHTML = '';
    $('access-panel').classList.add('hidden');
    $('console-title').textContent = `Provisionando ${$('vm-host').value}...`;

    try {
      const res = await api('/api/vms', {
        method: 'POST',
        body: JSON.stringify({
          hostname: $('vm-host').value,
          stackId: $('vm-stack').value,
          vcpus: Number($('vm-vcpu').value),
          ramMb: Number($('vm-ram').value),
          referenceHypervisor: $('vm-ref-hv').value,
        }),
      });
      await refreshState();
      attachStream(res.vm.id);
    } catch (err) {
      appendLog({ sec: ' 0.0', text: `[ERRO] ${err.message}`, kind: 'error' });
      btn.disabled = false;
      btn.textContent = 'Provisionar VM Real';
    }
  });

  $('btn-copy-ssh').addEventListener('click', () => {
    const cmd = $('access-ssh').textContent;
    if (cmd) {
      navigator.clipboard.writeText(cmd);
      $('btn-copy-ssh').textContent = 'Copiado!';
      setTimeout(() => ($('btn-copy-ssh').textContent = 'Copiar SSH'), 1500);
    }
  });

  document.querySelectorAll('.code-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      if (activeVmRecord) showCodeTab(activeVmRecord, tab.dataset.file);
    });
  });

  refreshState();
}

init();

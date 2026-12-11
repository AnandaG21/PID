// ============================================================
// SEM — JavaScript Principal
// ============================================================

document.addEventListener('DOMContentLoaded', function () {

  // Auto-fechar alertas após 5 segundos (pausa ao passar o mouse ou focar)
  document.querySelectorAll('.alert').forEach(alert => {
    let timer = setTimeout(() => fadeOut(alert), 5000);
    alert.addEventListener('mouseenter', () => clearTimeout(timer));
    alert.addEventListener('focusin', () => clearTimeout(timer));
    alert.addEventListener('mouseleave', () => {
      timer = setTimeout(() => fadeOut(alert), 3000);
    });
    const btn = alert.querySelector('.alert-close');
    if (btn) btn.addEventListener('click', () => {
      clearTimeout(timer);
      fadeOut(alert);
    });
  });

  // Confirmação de exclusão/cancelamento
  document.querySelectorAll('[data-confirm]').forEach(el => {
    el.addEventListener('click', function (e) {
      const msg = this.dataset.confirm || 'Tem certeza?';
      if (!confirm(msg)) e.preventDefault();
    });
  });

  // Formulários de exclusão (DELETE com method-override)
  document.querySelectorAll('.form-delete').forEach(form => {
    form.addEventListener('submit', function (e) {
      const msg = this.dataset.confirm || 'Confirmar exclusão?';
      if (!confirm(msg)) e.preventDefault();
    });
  });

  // Destaque da rota ativa no sidebar
  const current = window.location.pathname;
  document.querySelectorAll('.nav-link').forEach(link => {
    const href = link.getAttribute('href');
    if (href && href !== '/' && current.startsWith(href)) {
      link.classList.add('active');
      link.setAttribute('aria-current', 'page');
    }
  });

  // Máscara de CPF
  document.querySelectorAll('[data-mask="cpf"]').forEach(input => {
    input.addEventListener('input', function () {
      let v = this.value.replace(/\D/g, '').slice(0, 11);
      v = v.replace(/(\d{3})(\d)/, '$1.$2');
      v = v.replace(/(\d{3})(\d)/, '$1.$2');
      v = v.replace(/(\d{3})(\d{1,2})$/, '$1-$2');
      this.value = v;
    });
  });

  // Máscara de telefone
  document.querySelectorAll('[data-mask="telefone"]').forEach(input => {
    input.addEventListener('input', function () {
      let v = this.value.replace(/\D/g, '').slice(0, 11);
      if (v.length > 10) {
        v = v.replace(/(\d{2})(\d{5})(\d{4})/, '($1) $2-$3');
      } else {
        v = v.replace(/(\d{2})(\d{4})(\d{4})/, '($1) $2-$3');
      }
      this.value = v;
    });
  });

  // Máscara de CEP
  document.querySelectorAll('[data-mask="cep"]').forEach(input => {
    input.addEventListener('input', function () {
      let v = this.value.replace(/\D/g, '').slice(0, 8);
      v = v.replace(/(\d{5})(\d)/, '$1-$2');
      this.value = v;
    });
  });

  // Injeta token CSRF automaticamente nos formulários POST internos
  const csrfMeta = document.querySelector('meta[name="csrf-token"]');
  const csrfToken = csrfMeta ? csrfMeta.getAttribute('content') : '';
  if (csrfToken) {
    document.querySelectorAll('form[method="POST"], form[method="post"]').forEach(form => {
      if (!form.querySelector('input[name="_csrf"]')) {
        const input = document.createElement('input');
        input.type = 'hidden';
        input.name = '_csrf';
        input.value = csrfToken;
        form.appendChild(input);
      }
    });
  }

  // Busca de turmas por curso (matrícula)
  const cursoSelect = document.getElementById('curso_id');
  const turmaSelect = document.getElementById('turma_id');
  if (cursoSelect && turmaSelect) {
    cursoSelect.addEventListener('change', async function () {
      const cursoId = this.value;
      const optCurso = this.options[this.selectedIndex];
      const valorInput = document.getElementById('valor_mensalidade');
      if (valorInput && optCurso && optCurso.dataset.valor) {
        valorInput.value = optCurso.dataset.valor;
      }
      turmaSelect.innerHTML = '<option value="">Carregando...</option>';
      if (!cursoId) { turmaSelect.innerHTML = '<option value="">Selecione um curso primeiro</option>'; return; }
      try {
        const resp = await fetch(`/matriculas/turmas/${encodeURIComponent(cursoId)}`);
        const turmas = await resp.json();
        turmaSelect.innerHTML = '<option value="">Selecione a turma</option>';
        turmas.forEach(t => {
          const vagas = t.vagas || 0;
          const opt = document.createElement('option');
          opt.value = t.id;
          const horarioStr = t.dia_semana ? ` — ${t.dia_semana}${t.horario_inicio ? ' ' + t.horario_inicio.slice(0, 5) : ''}` : '';
          opt.textContent = `${t.nome}${horarioStr} (${vagas} vaga${vagas !== 1 ? 's' : ''})`;
          if (vagas <= 0) opt.disabled = true;
          opt.dataset.valor = t.curso_valor || '';
          turmaSelect.appendChild(opt);
        });
      } catch {
        turmaSelect.innerHTML = '<option value="">Erro ao carregar turmas</option>';
      }
    });

    turmaSelect.addEventListener('change', function () {
      const opt = this.options[this.selectedIndex];
      const valorInput = document.getElementById('valor_mensalidade');
      if (valorInput && opt && opt.dataset.valor) valorInput.value = opt.dataset.valor;
    });
  }

  // Busca alunos de turma selecionada (chamada/diário — DOM seguro contra XSS)
  const turmaDiario = document.getElementById('turma_id_diario');
  const alunosContainer = document.getElementById('alunos_presenca');
  if (turmaDiario && alunosContainer) {
    turmaDiario.addEventListener('change', async function () {
      const turmaId = this.value;
      alunosContainer.textContent = '';
      if (!turmaId) return;
      try {
        const resp = await fetch(`/desempenho/alunos/${encodeURIComponent(turmaId)}`);
        if (!resp.ok) throw new Error('Falha ao carregar alunos');
        const alunos = await resp.json();

        const card = document.createElement('div');
        card.className = 'card mt-3';
        const header = document.createElement('div');
        header.className = 'card-header';
        header.style.cssText = 'background:#e6f4ea;color:#000000';
        const h5 = document.createElement('h5');
        h5.style.cssText = 'margin:0;font-weight:600;color:#000000';
        h5.textContent = 'Alunos da Turma';
        header.appendChild(h5);

        const body = document.createElement('div');
        body.className = 'card-body';
        body.style.padding = '0';

        if (!Array.isArray(alunos) || alunos.length === 0) {
          const vazio = document.createElement('div');
          vazio.className = 'empty-state';
          vazio.style.padding = '24px';
          vazio.textContent = 'Nenhum aluno matriculado nesta turma.';
          body.appendChild(vazio);
        } else {
          const table = document.createElement('table');
          table.className = 'table';
          table.style.cssText = 'table-layout:fixed;width:100%;border-collapse:collapse';
          table.innerHTML = '<thead><tr style="background:#fef3c7"><th scope="col" style="color:#000000;text-align:center;width:30%;border-right:1px solid var(--border)">RA</th><th scope="col" style="color:#000000;text-align:center;width:45%;border-right:1px solid var(--border)">NOME</th><th scope="col" style="color:#000000;text-align:center;width:25%">PRESENTE (MARCADO)</th></tr></thead>';
          const tbody = document.createElement('tbody');
          alunos.forEach(a => {
            const nomeAluno = a.nome_exibicao || a.nome || '';
            const tr = document.createElement('tr');
            tr.style.color = '#000000';

            const tdRa = document.createElement('td');
            tdRa.style.cssText = 'text-align:center;border-right:1px solid var(--border)';
            const badge = document.createElement('span');
            badge.className = 'badge badge-secondary';
            badge.style.color = '#000000';
            badge.textContent = a.ra || '';
            tdRa.appendChild(badge);

            const tdNome = document.createElement('td');
            tdNome.style.cssText = 'text-align:center;border-right:1px solid var(--border);color:#000000;font-weight:600';
            tdNome.textContent = nomeAluno;

            const tdCheck = document.createElement('td');
            tdCheck.style.textAlign = 'center';
            const label = document.createElement('label');
            label.style.cssText = 'cursor:pointer;display:inline-flex;align-items:center;gap:6px';
            const input = document.createElement('input');
            input.type = 'checkbox';
            input.name = 'presenca_' + a.id;
            input.value = 'presente';
            input.checked = true;
            input.setAttribute('aria-label', 'Presença de ' + nomeAluno);
            input.style.cssText = 'width:18px;height:18px;cursor:pointer';
            label.appendChild(input);
            tdCheck.appendChild(label);

            tr.appendChild(tdRa);
            tr.appendChild(tdNome);
            tr.appendChild(tdCheck);
            tbody.appendChild(tr);
          });
          table.appendChild(tbody);
          body.appendChild(table);
        }

        card.appendChild(header);
        card.appendChild(body);
        alunosContainer.appendChild(card);
      } catch {
        const erroP = document.createElement('p');
        erroP.className = 'text-muted';
        erroP.textContent = 'Erro ao carregar alunos.';
        alunosContainer.appendChild(erroP);
      }
    });
    if (turmaDiario.value) turmaDiario.dispatchEvent(new Event('change'));
  }

  // Busca alunos da turma selecionada para registrar uma avaliação.
  const turmaAvaliacao = document.getElementById('turma_id_avaliacao');
  const alunoAvaliacao = document.getElementById('aluno_id_avaliacao');
  if (turmaAvaliacao && alunoAvaliacao) {
    turmaAvaliacao.addEventListener('change', async function () {
      const turmaId = this.value;
      alunoAvaliacao.innerHTML = '<option value="">Carregando...</option>';
      if (!turmaId) {
        alunoAvaliacao.innerHTML = '<option value="">Selecione a turma primeiro</option>';
        return;
      }
      try {
        const resp = await fetch(`/desempenho/alunos/${turmaId}`);
        if (!resp.ok) throw new Error('Não foi possível carregar os alunos.');
        const alunos = await resp.json();
        alunoAvaliacao.innerHTML = '<option value="">Selecione o aluno</option>';
        alunos.forEach(aluno => {
          const option = document.createElement('option');
          option.value = aluno.id;
          option.textContent = aluno.nome_exibicao || aluno.nome;
          alunoAvaliacao.appendChild(option);
        });
      } catch {
        alunoAvaliacao.innerHTML = '<option value="">Erro ao carregar alunos</option>';
      }
    });
  }

  // Imprimir boleto/comprovante
  document.querySelectorAll('.btn-print').forEach(btn => {
    btn.addEventListener('click', () => window.print());
  });

  // Tooltip simples
  document.querySelectorAll('[data-tooltip]').forEach(el => {
    el.title = el.dataset.tooltip;
  });
});

function fadeOut(el) {
  el.style.transition = 'opacity .4s, transform .4s';
  el.style.opacity = '0';
  el.style.transform = 'translateY(-8px)';
  setTimeout(() => el.remove(), 400);
}

// Formatar moeda no input
function formatarMoeda(input) {
  let value = input.value.replace(/\D/g, '');
  value = (parseInt(value) / 100).toFixed(2);
  input.value = value;
}

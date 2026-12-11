/* Tour de introdução do painel administrativo. */
(function () {
  const GRUPO = 'dashboard-admin-v1';
  const CHAVE_CONCLUIDO = 'tour-dashboard-admin-concluido';

  function iniciarQuandoPronto() {
    if (!window.tourguide || !document.getElementById('tour-dashboard-titulo')) return;

    const tour = new window.tourguide.TourGuideClient({
      steps: [
        {
          title: 'Bem-vindo ao painel',
          content: 'Aqui você acompanha os principais dados da escola e acessa os módulos de gestão.',
          target: '#tour-dashboard-titulo',
          order: 1,
          group: GRUPO
        },
        {
          title: 'Nova matrícula',
          content: 'Use este atalho para iniciar o cadastro de um aluno em uma turma.',
          target: '#tour-nova-matricula',
          order: 2,
          group: GRUPO
        },
        {
          title: 'Mensalidades',
          content: 'Aqui você acompanha as mensalidades dos alunos',
          target: '#tour-btn-mensalidades',
          order: 3,
          group: GRUPO
        },
        {
          title: 'Personalizar site',
          content: 'Ajuste a aparência e as informações exibidas no site da escola, como cores, imagens, textos e canais de contato.',
          target: '#tour-personalizar-site',
          order: 4,
          group: GRUPO
        },
        {
          title: 'Gestão acadêmica',
          content: 'Cadastre e organize alunos, professores, cursos, turmas e matrículas nesta área.',
          target: '#tour-modulo-academico',
          order: 5,
          group: GRUPO
        },
        {
          title: 'Ensino e organização',
          content: 'Nesta área você organiza os cursos, registra o conteúdo e a frequência no Diário de Aulas, acompanha o desempenho dos alunos e acessa relatórios acadêmicos.',
          target: '#tour-modulo-ensino-organizacao',
          order: 6,
          group: GRUPO
        },
        {
          title: 'Financeiro',
          content: 'Acompanhe mensalidades e os relatórios financeiros da escola.',
          target: '#tour-modulo-financeiro',
          order: 7,
          group: GRUPO
        },
        {
          title: 'Acessibilidade',
          content: 'Acesse opções como ajuste de fonte, alto contraste e outros recursos de acessibilidade.',
          target: '#a11y-topbar-btn',
          order: 8,
          group: GRUPO
        },
        {
          title: 'Administrador',
          content: 'Aqui você pode alterar sua senha e sair do sistema com segurança.',
          target: '#userMenuBtn',
          order: 9,
          group: GRUPO
        }
      ],
      dialogClass: 'sem-tour-dialog',
      backdropClass: 'sem-tour-backdrop',
      backdropColor: 'rgba(23, 77, 72, 0.72)',
      targetPadding: 10,
      nextLabel: 'Próximo',
      prevLabel: 'Voltar',
      finishLabel: 'Concluir',
      showStepProgress: true,
      showStepDots: true,
      completeOnFinish: true,
      exitOnEscape: true,
      autoScroll: true,
      autoScrollSmooth: true
    });

    const iniciar = () => tour.start(GRUPO);
    const reiniciar = document.getElementById('reiniciar-tour-admin');

    tour.onFinish(() => {
      localStorage.setItem(CHAVE_CONCLUIDO, 'true');
    });

    reiniciar?.addEventListener('click', () => {
      localStorage.removeItem(CHAVE_CONCLUIDO);
      tour.deleteFinishedTour(GRUPO);
      iniciar();
    });

    if (!localStorage.getItem(CHAVE_CONCLUIDO) && !tour.isFinished(GRUPO)) {
      window.setTimeout(iniciar, 500);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', iniciarQuandoPronto);
  } else {
    iniciarQuandoPronto();
  }
})();

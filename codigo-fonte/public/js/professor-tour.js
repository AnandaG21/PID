/* Tour de introdução do painel do professor. */
(function () {
  const GRUPO = 'dashboard-professor-v1';
  const CHAVE_CONCLUIDO = 'tour-dashboard-professor-concluido';

  function iniciarQuandoPronto() {
    if (!window.tourguide || !document.getElementById('tour-professor-titulo')) return;

    const tour = new window.tourguide.TourGuideClient({
      steps: [
        {
          title: 'Minhas turmas',
          content: 'Aqui estão as turmas atribuídas a você, com o período, dia e horário de cada aula.',
          target: '#tour-professor-titulo',
          order: 1,
          group: GRUPO
        },
        {
          title: 'Acompanhamento das turmas',
          content: 'Em cada turma, registre a presença, acesse o Diário de Classe e acompanhe o desempenho dos alunos.',
          target: '#tour-professor-turmas',
          order: 2,
          group: GRUPO
        },
        {
          title: 'Meus horários',
          content: 'Consulte os dias, horários e turmas das aulas atribuídas a você.',
          target: '#tour-prof-meus-horarios',
          order: 3,
          group: GRUPO
        },
        {
          title: 'Calendário',
          content: 'Use as setas para consultar outros meses e acompanhar a data atual.',
          target: '#tour-professor-calendario',
          order: 4,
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
          title: 'Menu do usuário',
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
    const reiniciar = document.getElementById('reiniciar-tour-professor');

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

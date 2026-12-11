(function () {
  const GRUPO = 'dashboard-aluno-v1';
  const CHAVE_CONCLUIDO = 'tour-dashboard-aluno-concluido';

  function iniciarQuandoPronto() {
    if (!window.tourguide || !document.getElementById('tour-aluno-titulo')) return;

    const steps = [
        {
          title: 'Bem-vindo ao seu painel',
          content: 'Aqui você consulta seus cursos, horários e mensalidades em um só lugar.',
          target: '#tour-aluno-titulo',
          order: 1,
          group: GRUPO
        },
        {
          title: 'Meus cursos',
          content: 'Confira as turmas em que você está matriculado, o professor responsável e os horários das aulas.',
          target: '#tour-meus-cursos',
          order: 2,
          group: GRUPO
        },
        {
          title: 'Mensalidades',
          content: 'Veja suas mensalidades pendentes e, quando disponível, escolha Pix, cartão ou boleto para realizar o pagamento.',
          target: '#tour-mensalidades',
          order: 3,
          group: GRUPO
        },
        {
          title: 'Acessibilidade',
          content: 'Acesse opções como ajuste de fonte, alto contraste e outros recursos de acessibilidade.',
          target: '#a11y-topbar-btn',
          order: 5,
          group: GRUPO
        },
        {
          title: 'Seu menu',
          content: 'Aqui você pode alterar sua senha e sair do sistema com segurança.',
          target: '#userMenuBtn',
          order: 6,
          group: GRUPO
        }
    ];

    if (document.getElementById('btn-toggle-all-cursos')) {
      steps.splice(3, 0, {
        title: 'Expandir mensalidades',
        content: 'Use este botão para abrir ou recolher todas as mensalidades de todos os seus cursos.',
        target: '#btn-toggle-all-cursos',
        order: 4,
        group: GRUPO
      });
    }

    const tour = new window.tourguide.TourGuideClient({
      steps,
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
    const reiniciar = document.getElementById('reiniciar-tour-aluno');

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

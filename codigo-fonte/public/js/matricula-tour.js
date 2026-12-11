(function () {
  const GRUPO = 'nova-matricula-v1';

  function iniciarQuandoPronto() {
    const responsaveis = document.getElementById('tour-responsaveis');

    if (!window.tourguide || !responsaveis) return;

    const tour = new window.tourguide.TourGuideClient({
      steps: [
        {
          title: 'Aluno menor de idade?',
          content: 'Ao marcar que o aluno é menor de idade, os campos desta seção são exibidos. Cadastre pelo menos o Responsável 1; o segundo responsável é opcional.',
          target: '#tour-responsaveis',
          order: 1,
          group: GRUPO
        },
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

    if (!tour.isFinished(GRUPO)) {
      window.setTimeout(() => tour.start(GRUPO), 500);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', iniciarQuandoPronto);
  } else {
    iniciarQuandoPronto();
  }
})();

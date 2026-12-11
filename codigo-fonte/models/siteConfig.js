const db = require('../utils/db');

let initPromise = null;
let cacheConfig = null;
let cacheExpiraEm = 0;
const CACHE_TTL_MS = 30 * 1000;

const DEFAULTS = {
  // Identidade & Home
  nome_escola:            'SEM — Escola de Música',
  slogan:                 'Sua música começa aqui',
  descricao_hero:         'Aprenda, pratique e descubra o seu talento com professores apaixonados por música.',
  logo_url:               '/assets/img/Escola Musical.png',
  logo_sistema_url:       '/assets/img/Escola Musical.png',
  hero_img:               '/assets/img/pexels-elii-6333886.jpg',

  // Sobre
  sobre_pagina_titulo:    'Sobre',
  sobre_pagina_subtitulo: 'A Escola de Música oferece uma jornada de aprendizado musical com técnica, criatividade e acolhimento para alunos de todas as idades.',
  sobre_titulo:           'Despertando talentos, transformando vidas.',
  sobre_citacao:          '"A música desenvolve técnica, criatividade, disciplina e confiança para a vida."',
  sobre_item1:            'Cursos para todas as idades e níveis.',
  sobre_item2:            'Professores experientes e acompanhamento próximo.',
  sobre_item3:            'Um ambiente acolhedor para aprender e criar.',
  sobre_img:              '/assets/img/fotomeio.png',

  // Cursos & Mensalidades
  cursos_pagina_titulo:    'Cursos',
  cursos_pagina_subtitulo: 'Encontre o instrumento, a voz e o ritmo que fazem sentido para você.',
  cursos_secao_titulo:     'Cursos',
  cursos_secao_subtitulo:  'Encontre o seu som',

  curso1_titulo:           'Musicalização Infantil',
  curso1_preco:            'A partir de R$ 199',
  curso1_preco_cheio:      'R$ 199,00',
  curso1_desc:             'Atividades lúdicas que apresentam ritmo, canto e instrumentos para crianças aprenderem brincando.',
  curso1_desc_longa:       'Uma iniciação lúdica para crianças conhecerem ritmo, canto, instrumentos e a alegria de fazer música.',
  curso1_alunos:           '210',
  curso1_img:              '/assets/img/pexels-cottonbro-9644498.jpg',

  curso2_titulo:           'Instrumentos',
  curso2_preco:            'A partir de R$ 249',
  curso2_preco_cheio:      'R$ 249,00',
  curso2_desc:             'Aulas de violão, piano, teclado, bateria e outros instrumentos, no seu ritmo.',
  curso2_desc_longa:       'Aulas práticas de violão, guitarra, piano, teclado, bateria e outros instrumentos, do iniciante ao avançado.',
  curso2_alunos:           '145',
  curso2_img:              '/assets/img/pexels-betusmusum-10131514.jpg',

  curso3_titulo:           'Canto e Performance',
  curso3_preco:            'A partir de R$ 249',
  curso3_preco_cheio:      'R$ 249,00',
  curso3_desc:             'Desenvolva técnica vocal, presença de palco e expressão artística em aulas práticas.',
  curso3_desc_longa:       'Desenvolva técnica vocal, interpretação e segurança para apresentar a sua música ao mundo.',
  curso3_alunos:           '80',
  curso3_img:              '/assets/img/pexels-pavel-danilyuk-7521358.jpg',

  // Professores
  prof_pagina_titulo:      'Professores',
  prof_pagina_subtitulo:   'Professores que unem técnica, repertório e paixão por ensinar música.',
  prof_secao_titulo:       'Professores',
  prof_secao_subtitulo:    'Nossa equipe de ensino',

  prof1_nome:              'Gustavo França',
  prof1_especialidade:     'Violão e Guitarra',
  prof1_bio:               'Aprendizado prático, repertório e técnica para cada etapa da sua jornada musical.',
  prof1_img:               '/assets/img/trainers/trainer-1.jpg',
  prof1_facebook:          '',
  prof1_instagram:         '',
  prof1_linkedin:          '',

  prof2_nome:              'Vanessa Castro',
  prof2_especialidade:     'Piano e Teclado',
  prof2_bio:               '"Os maiores limites que você enfrentará são aqueles que você impõe a si mesmo."',
  prof2_img:               '/assets/img/trainers/trainer-2.jpg',
  prof2_facebook:          '',
  prof2_instagram:         '',
  prof2_linkedin:          '',

  prof3_nome:              'Emily Romano',
  prof3_especialidade:     'Canto',
  prof3_bio:               'Encontre a sua voz com orientação técnica e liberdade de expressão.',
  prof3_img:               '/assets/img/trainers/trainer-3.jpg',
  prof3_facebook:          '',
  prof3_instagram:         '',
  prof3_linkedin:          '',

  // Mensalidades / Planos
  precos_pagina_titulo:    'Mensalidades',
  precos_pagina_subtitulo: 'Planos acessíveis para começar e evoluir na música com qualidade.',
  precos_secao_titulo:     'Planos',
  precos_secao_subtitulo:  'Nossas Mensalidades',

  // Contato & Rodapé
  contato_pagina_titulo:    'Contato',
  contato_pagina_subtitulo: 'Fale conosco e tire suas dúvidas. Estamos aqui para ajudar.',
  endereco:                'Avenida da Saudade, 572',
  cidade:                  'Presidente Prudente, SP',
  telefone:                '(18) 3272-2754',
  email:                   '',
  whatsapp:                '',
  facebook_url:            '',
  instagram_url:           '',
  linkedin_url:            '',
  rodape_texto:            'Aprenda música do seu jeito.',
  rodape_subtexto:         'Agende uma aula experimental.',
};

class SiteConfig {
  static async init() {
    if (!initPromise) {
      initPromise = SiteConfig._runInit().catch((err) => {
        initPromise = null;
        console.error('SiteConfig.init erro (não-fatal):', err.message);
      });
    }
    return initPromise;
  }

  static async _runInit() {
    await db.pool.query(`
      CREATE TABLE IF NOT EXISTS site_config (
        chave VARCHAR(100) PRIMARY KEY,
        valor TEXT NOT NULL DEFAULT '',
        updated_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);

    const chaves = Object.keys(DEFAULTS);
    const valores = chaves.map(k => DEFAULTS[k]);
    await db.pool.query(
      `INSERT INTO site_config (chave, valor)
       SELECT k, v FROM UNNEST($1::text[], $2::text[]) AS t(k, v)
       ON CONFLICT (chave) DO NOTHING`,
      [chaves, valores]
    );
  }

  static invalidarCache() {
    cacheConfig = null;
    cacheExpiraEm = 0;
  }

  static async getAll() {
    const agora = Date.now();
    if (cacheConfig && agora < cacheExpiraEm) {
      return { ...cacheConfig };
    }
    try {
      await SiteConfig.init();
      const [rows] = await db.query('SELECT chave, valor FROM site_config ORDER BY chave');
      const config = { ...DEFAULTS };
      rows.forEach(r => { config[r.chave] = r.valor; });
      cacheConfig = config;
      cacheExpiraEm = agora + CACHE_TTL_MS;
      return { ...config };
    } catch (err) {
      console.error('SiteConfig.getAll erro:', err.message);
      return { ...DEFAULTS };
    }
  }

  static async set(chave, valor) {
    await db.query(
      `INSERT INTO site_config (chave, valor, updated_at) VALUES ($1, $2, NOW())
       ON CONFLICT (chave) DO UPDATE SET valor = $2, updated_at = NOW()`,
      [chave, valor]
    );
    SiteConfig.invalidarCache();
  }

  static async setMany(obj) {
    await SiteConfig.init();
    const entradas = Object.entries(obj).filter(([, v]) => v !== undefined && v !== null);
    if (!entradas.length) return;
    const chaves = entradas.map(([k]) => k);
    const valores = entradas.map(([, v]) => String(v));
    await db.pool.query(
      `INSERT INTO site_config (chave, valor, updated_at)
       SELECT k, v, NOW() FROM UNNEST($1::text[], $2::text[]) AS t(k, v)
       ON CONFLICT (chave) DO UPDATE SET valor = EXCLUDED.valor, updated_at = NOW()`,
      [chaves, valores]
    );
    SiteConfig.invalidarCache();
  }
}

SiteConfig.DEFAULTS = DEFAULTS;
module.exports = SiteConfig;

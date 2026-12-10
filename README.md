# SEM - Sistema Escola Musical

Repositório oficial de entrega final da disciplina de **Projeto Integrador de Tecnologias (PIT)** da **Faculdade de Informática de Presidente Prudente (FIPP / UNOESTE)**.

- **Universidade:** Universidade do Oeste Paulista (UNOESTE) - FIPP
- **Disciplina:** Projeto Integrador de Tecnologias (PIT)
- **Professor condutor:** Mário Augusto Pazoti
- **Instituição parceira:** Ateliê Musical SNS
- **Sistema em produção:** https://pi-novo.vercel.app

---

## Descrição do Grupo

A **TechGenius** é a equipe responsável pelo levantamento de requisitos, modelagem, desenvolvimento e implantação do **Sistema Escola Musical (SEM)**. O grupo atua com foco na criação de soluções digitais educacionais que descomplicam a gestão escolar e aproximam administradores, professores, alunos e responsáveis de forma clara, organizada e prática.

- **Scrum Master:** Ananda Gabriela Fogaça Herculano

---

## Integrantes do Grupo (Nome e RA)

| Nome Completo | RA | Papel na Equipe |
| :--- | :--- | :--- |
| Ananda Gabriela Fogaça Herculano | `10482615122` | Scrum Master / Desenvolvedora Full Stack |
| Arthur Oliveira Cancian | `10482625835` | Desenvolvedor Back-End |
| Caique de Lima Santos | `10482615006` | Analista de Sistemas |
| Cauã Silva Macedo | `10482613941` | Engenheiro de Software |
| Ellen Priscila da Silva Oliveira | `10482625290` | Administradora de Banco de Dados |

---

## Descrição do Projeto

O **Sistema Escola Musical (SEM)** é uma aplicação web desenvolvida para otimizar a gestão administrativa, pedagógica e financeira de escolas de música, acompanhada de um portal institucional público personalizável.

### Perfis de acesso implementados

- **Adm Superior:** gerencia os usuários do sistema (criação, edição, ativação e exclusão de contas) e controla a liberação da tela de integrações para o administrador da escola, preservando a privacidade das contas da instituição.
- **Administrador (Secretaria):** gerencia alunos, professores, cursos e modalidades musicais, turmas, grade de horários, matrículas, vínculos de responsáveis, mensalidades (geração, baixa manual em dinheiro e emissão de recibos e comprovantes em PDF), relatórios gerenciais, personalização do site institucional e configuração das contas de e-mail e Mercado Pago (quando habilitada).
- **Professor:** visualiza suas turmas e horários, registra diários de classe com chamada de presença e acompanha/registra o desempenho dos alunos.
- **Aluno:** consulta seus cursos, horários e mensalidades agrupadas por curso, podendo pagar online via Mercado Pago (Pix, Boleto ou Cartão) e baixar recibos em PDF.
- **Responsável:** acompanha os cursos e mensalidades dos alunos vinculados à sua conta, podendo efetuar pagamentos e emitir recibos.

### Principais funcionalidades

- Portal institucional público (Início, Sobre, Cursos, Professores, Mensalidades e Contato) editável diretamente pelo painel administrativo.
- Autenticação por perfil, troca obrigatória de senha no primeiro acesso e recuperação de senha via código enviado por e-mail.
- Matrícula integrada com geração automática de RA, número de matrícula, parcelas mensais e conta de acesso inicial.
- Controle financeiro com baixa manual em dinheiro, pagamentos online integrados ao Mercado Pago (Pix, Boleto, Cartão e confirmação automática via webhook) e emissão de Recibo de Pagamento em PDF.
- Relatórios de alunos por turma, frequência, situação financeira das mensalidades e Comprovante de Matrícula em PDF.
- Recursos de acessibilidade no painel interno (alto contraste, ajuste de fonte, fonte para dislexia, modo simplificado e leitura por voz).

### Tecnologias utilizadas

- **Back-end:** Node.js, Express
- **Front-end:** EJS, HTML, CSS, JavaScript, Bootstrap Icons
- **Banco de dados:** PostgreSQL (`pg`)
- **Pagamentos:** API do Mercado Pago
- **E-mail:** Nodemailer (SMTP), Resend e SendGrid
- **Geração de PDF:** PDFKit (`pdfkit` e `svg-to-pdfkit`)
- **Hospedagem:** Vercel

---

## Itens Incluídos no Repositório (Organização)

```text
PID/
├── README.md                                        # Apresentação do grupo, projeto e organização do repositório
├── .gitignore                                       # Arquivos ignorados no versionamento
├── codigo-fonte/                                    # Código-fonte completo do Sistema Escola Musical (SEM)
│   ├── app.js                                       # Servidor Express e configuração principal
│   ├── package.json                                 # Dependências e scripts do projeto
│   ├── .env.example                                 # Modelo de variáveis de ambiente
│   ├── vercel.json                                  # Configuração de publicação na Vercel
│   ├── controllers/                                 # Regras de negócio e controle das requisições
│   ├── middleware/                                  # Autenticação, permissões, segurança e upload de imagens
│   ├── models/                                      # Acesso e consultas ao banco PostgreSQL
│   ├── routes/                                      # Rotas da aplicação
│   ├── services/                                    # Serviços de Mercado Pago, e-mail e geração de PDFs
│   ├── utils/                                       # Conexão com PostgreSQL e utilitários
│   ├── scripts/schema.sql                           # Script SQL de criação do banco de dados
│   ├── views/                                       # Telas da aplicação em EJS
│   └── public/                                      # Arquivos estáticos (CSS, JS e imagens)
├── documentacao/
│   ├── ERS-Sistema-Escola-Musical.pdf               # Especificação de Requisitos de Software (versão final)
│   └── declaracao-finalizacao/                      # Declaração de Finalização das Atividades do PIT (assinada e carimbada)
├── fotos/                                           # Registros fotográficos das atividades e implantação na instituição
└── video/                                           # Vídeo de apresentação das funções básicas implementadas (ou link)
```

### Resumo dos artefatos do PIT

| Artefato | Localização no Repositório | Situação |
| :--- | :--- | :--- |
| Código-fonte completo | [`codigo-fonte/`](codigo-fonte/) | Publicado |
| Especificação de Requisitos de Software (ERS) | [`documentacao/ERS-Sistema-Escola-Musical.pdf`](documentacao/ERS-Sistema-Escola-Musical.pdf) | Publicado |
| Declaração de Finalização (assinada e carimbada) | [`documentacao/declaracao-finalizacao/`](documentacao/declaracao-finalizacao/) | Pasta pronta para anexo |
| Registros fotográficos | [`fotos/`](fotos/) | Pasta pronta para anexo |
| Vídeo de apresentação do sistema | [`video/`](video/) | Pasta pronta para anexo / link |

---

## Como Executar o Código-Fonte Localmente

1. Acesse a pasta do código-fonte e instale as dependências:
   ```bash
   cd codigo-fonte
   npm install
   ```

2. Crie o arquivo `.env` com base no modelo `.env.example` e configure `DATABASE_URL` (ou variáveis locais do PostgreSQL) e `SESSION_SECRET`:
   ```bash
   cp .env.example .env
   ```

3. Execute o script `codigo-fonte/scripts/schema.sql` no PostgreSQL para criar as tabelas.

4. Inicie o servidor:
   ```bash
   npm start
   ```

5. Acesse `http://localhost:3000` no navegador.

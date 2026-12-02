# TezoBoutique — Déploiement Vercel + Neon PostgreSQL (`tezouB`)

Ce dossier contient l'architecture Laravel 11 + Composer prête pour un déploiement sur **Vercel** avec une base **Neon (PostgreSQL)** nommée `tezouB`.

## Variables d'environnement à configurer sur Vercel

Dans **Vercel → Settings → Environment Variables**, renseignez :

- `APP_KEY` (généré via `php artisan key:generate --show`)
- `APP_URL` (votre URL Vercel, ex. `https://tezoboutique.vercel.app`)
- `DB_CONNECTION=pgsql`
- `DB_URL` ou `DATABASE_URL` (chaîne de connexion **Pooled** fournie par Neon avec `?sslmode=require`)
- `DB_DATABASE=tezouB`
- `DB_SSLMODE=require`
- `JWT_SECRET` (généré via `php artisan jwt:secret --show` ou clé aléatoire 64 caractères)
- `ADMIN_NAME` (`Anne-Marie Tezou`)
- `ADMIN_EMAIL` (votre e-mail administrateur)
- `ADMIN_PASSWORD` (votre mot de passe administrateur)

## Initialisation de la base Neon (`tezouB`)

```bash
cd laravel-tezouboutique
composer install --no-dev --optimize-autoloader
cp .env.example .env
# Renseignez DB_URL (Neon), JWT_SECRET, ADMIN_EMAIL et ADMIN_PASSWORD dans .env
php artisan migrate --force
php artisan db:seed --force
```

Dès le déploiement sur Vercel, l'administrateur peut se connecter immédiatement via `/api/auth/login` avec `ADMIN_EMAIL` et `ADMIN_PASSWORD` (synchronisation automatique et hachage sécurisé en base `tezouB`).

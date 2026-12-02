# TezoBoutique — Environnement Laravel 11 & Composer (`tezouB`)

Ce dossier contient l'architecture complète Laravel 11 + Composer configurée pour la base de données `tezouB`, l'authentification JWT (`tymon/jwt-auth`), le hachage robuste (`Hash::make`), et le temps réel (`laravel/reverb`).

## Installation locale PHP / Composer

```bash
cd laravel-tezouboutique
composer install
cp .env.example .env
php artisan key:generate
php artisan jwt:secret
# Configurer DB_DATABASE=tezouB ainsi que ADMIN_EMAIL / ADMIN_PASSWORD dans .env
php artisan migrate
php artisan reverb:start
php artisan serve
```

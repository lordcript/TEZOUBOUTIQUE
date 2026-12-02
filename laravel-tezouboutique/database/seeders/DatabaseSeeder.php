<?php

namespace Database\Seeders;

use App\Models\User;
use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;

class DatabaseSeeder extends Seeder
{
    public function run(): void
    {
        $adminEmail = strtolower(trim((string) config('boutique.admin_email')));
        $adminPassword = (string) config('boutique.admin_password');

        if ($adminEmail !== '' && $adminPassword !== '') {
            User::updateOrCreate(
                ['email' => $adminEmail],
                [
                    'name' => (string) config('boutique.admin_name', 'Anne-Marie Tezou'),
                    'password' => Hash::make($adminPassword),
                    'role' => 'admin',
                ]
            );
        }

        if (DB::table('products')->count() === 0) {
            DB::table('products')->insert([
                [
                    'name' => 'Sac Structuré Chrisbella Bleu Nuit',
                    'category' => 'Sacs à main',
                    'price' => 48000,
                    'currency' => 'FCFA',
                    'stock' => 8,
                    'description' => 'Cuir grainé souple avec anse chaîne dorée entrelacée de ruban satiné et bandoulière amovible.',
                    'admin_comment' => 'Notre pièce signature de la saison : tenue impeccable du matin au soir.',
                    'image_url' => '/assets/aistudio/image_d91a8ac8.png',
                    'featured' => true,
                    'created_at' => now(),
                    'updated_at' => now(),
                ],
                [
                    'name' => 'Escarpins Satin Noir & Chaîne Dorée',
                    'category' => 'Chaussures',
                    'price' => 42000,
                    'currency' => 'FCFA',
                    'stock' => 12,
                    'description' => 'Bout pointu affiné en satin noir doublé cuir véritable, maillons dorés sculptés.',
                    'admin_comment' => 'Modèle ultra confortable malgré la hauteur du talon.',
                    'image_url' => '/assets/aistudio/shoes_stiletto_editorial.jpg',
                    'featured' => true,
                    'created_at' => now(),
                    'updated_at' => now(),
                ],
            ]);
        }
    }
}

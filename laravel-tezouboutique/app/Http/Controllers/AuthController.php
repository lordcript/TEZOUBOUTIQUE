<?php

namespace App\Http\Controllers;

use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Hash;
use Tymon\JWTAuth\Facades\JWTAuth;

class AuthController extends Controller
{
    public function setupStatus(): JsonResponse
    {
        $envConfigured = filled(config('boutique.admin_email')) && filled(config('boutique.admin_password'));
        $adminExists = User::where('role', 'admin')->exists();

        return response()->json([
            'needsAdminClaim' => !$adminExists && !$envConfigured,
        ]);
    }

    public function login(Request $request): JsonResponse
    {
        $credentials = $request->validate([
            'email' => ['required', 'email'],
            'password' => ['required', 'string'],
        ]);

        $email = strtolower(trim($credentials['email']));
        $password = $credentials['password'];

        // Synchronisation automatique de l'administrateur configuré sur Vercel (ADMIN_EMAIL / ADMIN_PASSWORD)
        $envAdminEmail = strtolower(trim((string) config('boutique.admin_email')));
        $envAdminPassword = (string) config('boutique.admin_password');

        if ($envAdminEmail !== '' && $envAdminPassword !== '' && hash_equals($envAdminEmail, $email)) {
            if (!hash_equals($envAdminPassword, $password)) {
                return response()->json(['error' => 'Identifiants incorrects.'], 401);
            }

            $user = User::updateOrCreate(
                ['email' => $envAdminEmail],
                [
                    'name' => (string) config('boutique.admin_name', 'Anne-Marie Tezou'),
                    'password' => Hash::make($envAdminPassword),
                    'role' => 'admin',
                    'last_seen_at' => now(),
                ]
            );

            $token = JWTAuth::fromUser($user);
            return response()->json([
                'token' => $token,
                'user' => [
                    'id' => $user->id,
                    'name' => $user->name,
                    'email' => $user->email,
                    'role' => $user->role,
                ],
            ]);
        }

        $user = User::where('email', $email)->first();

        if (!$user || !Hash::check($password, $user->password)) {
            return response()->json(['error' => 'Identifiants incorrects.'], 401);
        }

        $user->update(['last_seen_at' => now()]);
        $token = JWTAuth::fromUser($user);

        return response()->json([
            'token' => $token,
            'user' => [
                'id' => $user->id,
                'name' => $user->name,
                'email' => $user->email,
                'role' => $user->role,
            ],
        ]);
    }

    public function register(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'name' => ['required', 'string', 'min:2', 'max:80'],
            'email' => ['required', 'email', 'unique:users,email'],
            'password' => ['required', 'string', 'min:6'],
        ]);

        $user = User::create([
            'name' => trim($validated['name']),
            'email' => strtolower(trim($validated['email'])),
            'password' => Hash::make($validated['password']),
            'role' => 'client',
            'last_seen_at' => now(),
        ]);

        $token = JWTAuth::fromUser($user);
        return response()->json([
            'token' => $token,
            'user' => [
                'id' => $user->id,
                'name' => $user->name,
                'email' => $user->email,
                'role' => $user->role,
            ],
        ], 201);
    }

    public function claimAdmin(Request $request): JsonResponse
    {
        $envConfigured = filled(config('boutique.admin_email')) && filled(config('boutique.admin_password'));
        if ($envConfigured || User::where('role', 'admin')->exists()) {
            return response()->json(['error' => 'Compte administrateur déjà initialisé.'], 403);
        }

        $validated = $request->validate([
            'name' => ['nullable', 'string', 'max:80'],
            'email' => ['required', 'email'],
            'password' => ['required', 'string', 'min:8'],
        ]);

        $user = User::create([
            'name' => $validated['name'] ?? 'Administratrice TezoBoutique',
            'email' => strtolower(trim($validated['email'])),
            'password' => Hash::make($validated['password']),
            'role' => 'admin',
            'last_seen_at' => now(),
        ]);

        $token = JWTAuth::fromUser($user);
        return response()->json([
            'token' => $token,
            'user' => [
                'id' => $user->id,
                'name' => $user->name,
                'email' => $user->email,
                'role' => $user->role,
            ],
        ], 201);
    }

    public function me(): JsonResponse
    {
        $user = auth()->user();
        return response()->json([
            'user' => $user ? [
                'id' => $user->id,
                'name' => $user->name,
                'email' => $user->email,
                'role' => $user->role,
            ] : null,
        ]);
    }
}

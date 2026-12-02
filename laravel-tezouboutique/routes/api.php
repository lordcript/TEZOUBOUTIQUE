<?php

use App\Http\Controllers\AuthController;
use App\Http\Controllers\ProductController;
use App\Http\Controllers\AnalyticsController;
use App\Http\Controllers\ChatController;
use Illuminate\Support\Facades\Route;

// Connexion unifiée Client & Admin (même lien d'accès)
Route::get('/auth/setup-status', [AuthController::class, 'setupStatus']);
Route::post('/auth/login', [AuthController::class, 'login']);
Route::post('/auth/register', [AuthController::class, 'register']);
Route::post('/auth/claim-admin', [AuthController::class, 'claimAdmin']);
Route::get('/auth/me', [AuthController::class, 'me'])->middleware('auth:api');

// Catalogue public & commentaires
Route::get('/products', [ProductController::class, 'index']);
Route::get('/products/{id}', [ProductController::class, 'show']);
Route::post('/products/{id}/comments', [ProductController::class, 'storeComment']);

// Suivi visiteurs & messagerie visiteur/client
Route::post('/analytics/visit', [AnalyticsController::class, 'recordVisit']);
Route::get('/messages/my-thread', [ChatController::class, 'myThread']);
Route::post('/messages', [ChatController::class, 'sendMessage']);

// Routes protégées Administrateur (JWT + rôle admin)
Route::middleware(['auth:api', 'admin'])->prefix('admin')->group(function () {
    Route::post('/products', [ProductController::class, 'store']);
    Route::put('/products/{id}', [ProductController::class, 'update']);
    Route::delete('/products/{id}', [ProductController::class, 'destroy']);
    Route::delete('/comments/{id}', [ProductController::class, 'destroyComment']);

    Route::get('/analytics', [AnalyticsController::class, 'summary']);
    Route::get('/clients', [AnalyticsController::class, 'activeClients']);

    Route::get('/threads', [ChatController::class, 'threads']);
    Route::get('/threads/{threadId}/messages', [ChatController::class, 'threadMessages']);
    Route::post('/threads/{threadId}/reply', [ChatController::class, 'reply']);
});

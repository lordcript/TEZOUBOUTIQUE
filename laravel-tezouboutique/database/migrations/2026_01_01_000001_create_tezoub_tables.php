<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration {
    public function up(): void
    {
        Schema::create('users', function (Blueprint $table) {
            $table->id();
            $table->string('name');
            $table->string('email')->unique();
            $table->string('password');
            $table->string('role', 20)->default('client')->index();
            $table->timestamp('last_seen_at')->nullable();
            $table->timestamps();
        });

        Schema::create('products', function (Blueprint $table) {
            $table->id();
            $table->string('name');
            $table->string('category')->index();
            $table->unsignedBigInteger('price');
            $table->string('currency', 10)->default('FCFA');
            $table->unsignedInteger('stock')->default(1);
            $table->text('description')->nullable();
            $table->text('admin_comment')->nullable();
            $table->string('image_url', 500);
            $table->boolean('featured')->default(false);
            $table->timestamps();
        });

        Schema::create('product_comments', function (Blueprint $table) {
            $table->id();
            $table->foreignId('product_id')->constrained('products')->cascadeOnDelete();
            $table->string('author_name');
            $table->string('author_role', 20)->default('visitor');
            $table->text('content');
            $table->timestamps();
        });

        Schema::create('visitor_logs', function (Blueprint $table) {
            $table->id();
            $table->string('visitor_id')->index();
            $table->string('path')->default('/');
            $table->string('user_agent')->nullable();
            $table->timestamp('visited_at')->useCurrent()->index();
        });

        Schema::create('chat_threads', function (Blueprint $table) {
            $table->string('id')->primary();
            $table->string('participant_name');
            $table->string('participant_email')->nullable();
            $table->foreignId('user_id')->nullable()->constrained('users')->nullOnDelete();
            $table->boolean('is_registered')->default(false);
            $table->unsignedInteger('unread_admin')->default(0);
            $table->timestamp('last_message_at')->useCurrent();
        });

        Schema::create('messages', function (Blueprint $table) {
            $table->id();
            $table->string('thread_id')->index();
            $table->foreign('thread_id')->references('id')->on('chat_threads')->cascadeOnDelete();
            $table->string('sender_role', 20);
            $table->string('sender_name');
            $table->text('content');
            $table->boolean('is_read')->default(false);
            $table->timestamps();
        });

        Schema::create('orders', function (Blueprint $table) {
            $table->id();
            $table->string('order_code', 32)->unique();
            $table->string('customer_name');
            $table->string('customer_phone', 40);
            $table->string('customer_address', 255);
            $table->json('items_json');
            $table->unsignedBigInteger('total_amount');
            $table->string('status', 40)->default('Confirmée');
            $table->timestamps();
        });

        // Table cache requise par CACHE_STORE=database sur Vercel
        Schema::create('cache', function (Blueprint $table) {
            $table->string('key')->primary();
            $table->mediumText('value');
            $table->integer('expiration');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('cache');
        Schema::dropIfExists('orders');
        Schema::dropIfExists('messages');
        Schema::dropIfExists('chat_threads');
        Schema::dropIfExists('visitor_logs');
        Schema::dropIfExists('product_comments');
        Schema::dropIfExists('products');
        Schema::dropIfExists('users');
    }
};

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
            $table->enum('role', ['admin', 'client'])->default('client');
            $table->timestamp('last_seen_at')->nullable();
            $table->timestamps();
        });

        Schema::create('products', function (Blueprint $table) {
            $table->id();
            $table->string('name');
            $table->string('category');
            $table->unsignedBigInteger('price');
            $table->string('currency', 10)->default('FCFA');
            $table->unsignedInteger('stock')->default(1);
            $table->text('description')->nullable();
            $table->text('admin_comment')->nullable();
            $table->string('image_url');
            $table->boolean('featured')->default(false);
            $table->timestamps();
        });

        Schema::create('product_comments', function (Blueprint $table) {
            $table->id();
            $table->foreignId('product_id')->constrained('products')->cascadeOnDelete();
            $table->string('author_name');
            $table->string('author_role')->default('visitor');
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
            $table->enum('sender_role', ['admin', 'client', 'visitor']);
            $table->string('sender_name');
            $table->text('content');
            $table->boolean('is_read')->default(false);
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('messages');
        Schema::dropIfExists('chat_threads');
        Schema::dropIfExists('visitor_logs');
        Schema::dropIfExists('product_comments');
        Schema::dropIfExists('products');
        Schema::dropIfExists('users');
    }
};

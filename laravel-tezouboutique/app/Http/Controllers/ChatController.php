<?php

namespace App\Http\Controllers;

use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

class ChatController extends Controller
{
    public function myThread(Request $request): JsonResponse
    {
        $threadId = auth()->check()
            ? 'user-' . auth()->id()
            : 'visitor-' . $request->query('visitorId', '');

        $messages = DB::table('messages')->where('thread_id', $threadId)->orderBy('id')->get();
        return response()->json(compact('threadId', 'messages'));
    }

    public function sendMessage(Request $request): JsonResponse
    {
        $data = $request->validate([
            'visitorId' => ['nullable', 'string'],
            'senderName' => ['nullable', 'string', 'max:60'],
            'senderEmail' => ['nullable', 'email'],
            'content' => ['required', 'string', 'max:1200'],
        ]);

        $threadId = auth()->check() ? 'user-' . auth()->id() : 'visitor-' . $data['visitorId'];
        $senderName = auth()->check() ? auth()->user()->name : ($data['senderName'] ?: 'Visiteur TezoBoutique');

        DB::table('chat_threads')->updateOrInsert(
            ['id' => $threadId],
            [
                'participant_name' => $senderName,
                'participant_email' => auth()->check() ? auth()->user()->email : ($data['senderEmail'] ?? ''),
                'user_id' => auth()->id(),
                'is_registered' => auth()->check(),
                'last_message_at' => now(),
            ]
        );
        DB::table('chat_threads')->where('id', $threadId)->increment('unread_admin');

        $msgId = DB::table('messages')->insertGetId([
            'thread_id' => $threadId,
            'sender_role' => auth()->check() ? 'client' : 'visitor',
            'sender_name' => $senderName,
            'content' => $data['content'],
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        return response()->json(['threadId' => $threadId, 'message' => DB::table('messages')->find($msgId)], 201);
    }

    public function threads(): JsonResponse
    {
        return response()->json(['threads' => DB::table('chat_threads')->orderByDesc('last_message_at')->get()]);
    }

    public function threadMessages(string $threadId): JsonResponse
    {
        DB::table('chat_threads')->where('id', $threadId)->update(['unread_admin' => 0]);
        $messages = DB::table('messages')->where('thread_id', $threadId)->orderBy('id')->get();
        return response()->json(compact('messages'));
    }

    public function reply(Request $request, string $threadId): JsonResponse
    {
        $data = $request->validate(['content' => ['required', 'string', 'max:1200']]);
        DB::table('chat_threads')->where('id', $threadId)->update(['last_message_at' => now(), 'unread_admin' => 0]);

        $msgId = DB::table('messages')->insertGetId([
            'thread_id' => $threadId,
            'sender_role' => 'admin',
            'sender_name' => auth()->user()->name ?? 'TezoBoutique',
            'content' => $data['content'],
            'is_read' => true,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        return response()->json(['message' => DB::table('messages')->find($msgId)], 201);
    }
}

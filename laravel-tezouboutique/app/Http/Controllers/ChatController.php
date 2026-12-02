<?php

namespace App\Http\Controllers;

use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

class ChatController extends Controller
{
    public function myThread(Request $request): JsonResponse
    {
        $user = auth('api')->user();
        $visitorId = trim((string) $request->query('visitorId', ''));

        if ($user) {
            $threadId = 'user-' . $user->id;
        } elseif ($visitorId !== '') {
            $threadId = 'visitor-' . substr($visitorId, 0, 80);
        } else {
            return response()->json(['threadId' => '', 'messages' => []]);
        }

        $messages = DB::table('messages')->where('thread_id', $threadId)->orderBy('id')->get();
        return response()->json(compact('threadId', 'messages'));
    }

    public function sendMessage(Request $request): JsonResponse
    {
        $data = $request->validate([
            'visitorId' => ['nullable', 'string', 'max:80'],
            'senderName' => ['nullable', 'string', 'max:60'],
            'senderEmail' => ['nullable', 'email', 'max:100'],
            'content' => ['required', 'string', 'max:1200'],
        ]);

        $user = auth('api')->user();
        $visitorId = trim((string) ($data['visitorId'] ?? ''));

        if (!$user && $visitorId === '') {
            return response()->json(['error' => 'Identifiant de session visiteur manquant.'], 400);
        }

        $threadId = $user ? 'user-' . $user->id : 'visitor-' . $visitorId;
        $senderName = $user ? $user->name : (trim((string) ($data['senderName'] ?? '')) ?: 'Visiteur TezoBoutique');
        $senderEmail = $user ? $user->email : trim((string) ($data['senderEmail'] ?? ''));

        $existing = DB::table('chat_threads')->where('id', $threadId)->first();
        if (!$existing) {
            DB::table('chat_threads')->insert([
                'id' => $threadId,
                'participant_name' => $senderName,
                'participant_email' => $senderEmail,
                'user_id' => $user?->id,
                'is_registered' => (bool) $user,
                'unread_admin' => 1,
                'last_message_at' => now(),
            ]);
        } else {
            DB::table('chat_threads')->where('id', $threadId)->update([
                'participant_name' => $senderName,
                'participant_email' => $senderEmail !== '' ? $senderEmail : $existing->participant_email,
                'last_message_at' => now(),
            ]);
            DB::table('chat_threads')->where('id', $threadId)->increment('unread_admin');
        }

        $msgId = DB::table('messages')->insertGetId([
            'thread_id' => $threadId,
            'sender_role' => $user ? 'client' : 'visitor',
            'sender_name' => $senderName,
            'content' => $data['content'],
            'is_read' => false,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        return response()->json(['threadId' => $threadId, 'message' => DB::table('messages')->find($msgId)], 201);
    }

    public function threads(): JsonResponse
    {
        $threads = DB::table('chat_threads as t')
            ->select('t.*')
            ->selectSub(
                DB::table('messages as m')
                    ->select('m.content')
                    ->whereColumn('m.thread_id', 't.id')
                    ->orderByDesc('m.id')
                    ->limit(1),
                'last_message'
            )
            ->orderByDesc('t.last_message_at')
            ->get();

        return response()->json(['threads' => $threads]);
    }

    public function threadMessages(string $threadId): JsonResponse
    {
        DB::table('chat_threads')->where('id', $threadId)->update(['unread_admin' => 0]);
        DB::table('messages')
            ->where('thread_id', $threadId)
            ->where('sender_role', '!=', 'admin')
            ->update(['is_read' => true]);

        $messages = DB::table('messages')->where('thread_id', $threadId)->orderBy('id')->get();
        return response()->json(compact('messages'));
    }

    public function reply(Request $request, string $threadId): JsonResponse
    {
        $data = $request->validate(['content' => ['required', 'string', 'max:1200']]);
        DB::table('chat_threads')->where('id', $threadId)->update([
            'last_message_at' => now(),
            'unread_admin' => 0,
        ]);

        $admin = auth('api')->user();
        $msgId = DB::table('messages')->insertGetId([
            'thread_id' => $threadId,
            'sender_role' => 'admin',
            'sender_name' => $admin?->name ?? 'TezoBoutique',
            'content' => $data['content'],
            'is_read' => true,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        return response()->json(['message' => DB::table('messages')->find($msgId)], 201);
    }
}

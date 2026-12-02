<?php

namespace App\Http\Controllers;

use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

class ProductController extends Controller
{
    private function isSafeImageUrl(string $url): bool
    {
        $trimmed = trim($url);
        if ($trimmed === '' || str_contains($trimmed, '..')) {
            return false;
        }
        if (str_starts_with($trimmed, '/assets/') || str_starts_with($trimmed, '/uploads/')) {
            return true;
        }
        $scheme = parse_url($trimmed, PHP_URL_SCHEME);
        return in_array($scheme, ['https', 'http'], true);
    }

    public function index(Request $request): JsonResponse
    {
        $query = DB::table('products')->orderByDesc('featured')->orderByDesc('id');

        if ($request->filled('category') && $request->string('category')->toString() !== 'Tout') {
            $query->where('category', $request->string('category')->toString());
        }
        if ($request->filled('q')) {
            $term = '%' . $request->string('q')->toString() . '%';
            $op = DB::connection()->getDriverName() === 'pgsql' ? 'ilike' : 'like';
            $query->where(fn ($q) => $q->where('name', $op, $term)->orWhere('description', $op, $term));
        }

        return response()->json([
            'products' => $query->get(),
            'categories' => DB::table('products')->distinct()->orderBy('category')->pluck('category'),
        ]);
    }

    public function show(int $id): JsonResponse
    {
        $product = DB::table('products')->where('id', $id)->first();
        if (!$product) {
            return response()->json(['error' => 'Article introuvable'], 404);
        }
        $comments = DB::table('product_comments')->where('product_id', $id)->orderByDesc('id')->get();
        return response()->json(['product' => $product, 'comments' => $comments]);
    }

    public function store(Request $request): JsonResponse
    {
        $data = $request->validate([
            'name' => ['required', 'string', 'max:150'],
            'category' => ['required', 'string', 'max:80'],
            'price' => ['required', 'integer', 'min:1'],
            'stock' => ['required', 'integer', 'min:0'],
            'description' => ['nullable', 'string'],
            'admin_comment' => ['nullable', 'string'],
            'image_url' => ['required', 'string', 'max:500'],
            'featured' => ['boolean'],
        ]);

        if (!$this->isSafeImageUrl($data['image_url'])) {
            return response()->json(['error' => 'URL d’image invalide.'], 400);
        }

        $id = DB::table('products')->insertGetId([
            'name' => $data['name'],
            'category' => $data['category'],
            'price' => $data['price'],
            'stock' => $data['stock'],
            'description' => $data['description'] ?? '',
            'admin_comment' => $data['admin_comment'] ?? '',
            'image_url' => $data['image_url'],
            'featured' => (bool) ($data['featured'] ?? false),
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        return response()->json(['product' => DB::table('products')->where('id', $id)->first()], 201);
    }

    public function update(Request $request, int $id): JsonResponse
    {
        $data = $request->validate([
            'name' => ['required', 'string', 'max:150'],
            'category' => ['required', 'string', 'max:80'],
            'price' => ['required', 'integer', 'min:1'],
            'stock' => ['required', 'integer', 'min:0'],
            'description' => ['nullable', 'string'],
            'admin_comment' => ['nullable', 'string'],
            'image_url' => ['required', 'string', 'max:500'],
            'featured' => ['boolean'],
        ]);

        if (!$this->isSafeImageUrl($data['image_url'])) {
            return response()->json(['error' => 'URL d’image invalide.'], 400);
        }

        $data['featured'] = (bool) ($data['featured'] ?? false);
        DB::table('products')->where('id', $id)->update(array_merge($data, ['updated_at' => now()]));
        return response()->json(['product' => DB::table('products')->where('id', $id)->first()]);
    }

    public function destroy(int $id): JsonResponse
    {
        DB::table('products')->where('id', $id)->delete();
        return response()->json(['deleted' => true]);
    }

    public function storeComment(Request $request, int $id): JsonResponse
    {
        $data = $request->validate([
            'author_name' => ['required', 'string', 'max:60'],
            'content' => ['required', 'string', 'min:2', 'max:600'],
        ]);

        $commentId = DB::table('product_comments')->insertGetId([
            'product_id' => $id,
            'author_name' => $data['author_name'],
            'author_role' => auth('api')->check() ? auth('api')->user()->role : 'visitor',
            'content' => $data['content'],
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        return response()->json(['comment' => DB::table('product_comments')->where('id', $commentId)->first()], 201);
    }

    public function destroyComment(int $id): JsonResponse
    {
        DB::table('product_comments')->where('id', $id)->delete();
        return response()->json(['deleted' => true]);
    }
}

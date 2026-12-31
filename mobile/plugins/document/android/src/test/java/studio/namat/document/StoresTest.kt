package studio.namat.document

import java.io.File
import org.json.JSONObject
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class StoresTest {
    @get:Rule
    val folder = TemporaryFolder()

    @Test
    fun aStageIsCompleteOnlyWithItsAnnouncedSize() {
        val stages = Stages(folder.newFolder())
        val stage = stages.begin(6)
        stages.append(stage, byteArrayOf(1, 2, 3))
        assertThrows(NamatException::class.java) { stages.complete(stage) }
        stages.append(stage, byteArrayOf(4, 5, 6))

        assertArrayEquals(byteArrayOf(1, 2, 3, 4, 5, 6), stages.complete(stage).readBytes())

        stages.drop(stage)
        assertEquals(Codes.UNKNOWN_STAGE, assertThrows(NamatException::class.java) { stages.complete(stage) }.code)
    }

    @Test
    fun aStageNameCannotLeaveTheFolder() {
        val stages = Stages(folder.newFolder("stages"))
        folder.newFile("secret").writeText("x")

        assertThrows(NamatException::class.java) { stages.complete("../secret") }
        stages.drop("../secret")

        assertTrue(File(folder.root, "secret").exists())
    }

    @Test
    fun moreThanTheStorageHoldsIsRefusedAtTheStart() {
        val error = assertThrows(NamatException::class.java) { Stages(folder.newFolder()).begin(Long.MAX_VALUE / 2) }
        assertEquals(Codes.NO_SPACE, error.code)
    }

    @Test
    fun aDraftIsReplacedAsAWholeAndDropped() {
        val drafts = Drafts(folder.newFolder(), free = { Long.MAX_VALUE })
        val file = folder.newFile()
        file.writeText("one")
        drafts.keep("a/b", "{\"n\":1}", file, now = 1)
        file.writeText("two")
        drafts.keep("a/b", "{\"n\":2}", file, now = 2)

        val draft = drafts.all().single()
        assertEquals("a/b", draft.id)
        assertEquals("{\"n\":2}", draft.meta)
        assertEquals("two", draft.data.readText())
        assertEquals(2, draft.data.parentFile!!.list()!!.size)

        drafts.drop(listOf("a/b"))
        assertTrue(drafts.all().isEmpty())
    }

    @Test
    fun aDraftCanChangeWhatIsBesideItWithoutSendingTheContentAgain() {
        val drafts = Drafts(folder.newFolder(), free = { Long.MAX_VALUE })
        assertEquals(Codes.NO_CONTENT, assertThrows(NamatException::class.java) { drafts.keep("a", "1", null) }.code)
        drafts.keep("a", "1", folder.newFile().apply { writeText("content") })
        drafts.keep("a", "2", null)

        val draft = drafts.all().single()
        assertEquals("2", draft.meta)
        assertEquals("content", draft.data.readText())
    }

    @Test
    fun draftsAreRefusedNotDroppedWhenThereIsNoRoom() {
        var free = 1000L
        val drafts = Drafts(folder.newFolder(), mostBytes = 10, leaveFree = 100, free = { free })
        val six = folder.newFile().apply { writeText("123456") }
        drafts.keep("a", "1", six)

        assertEquals(Codes.NO_SPACE, assertThrows(NamatException::class.java) { drafts.keep("b", "1", six) }.code)
        // its own old content does not count against it
        drafts.keep("a", "2", six)
        free = 105
        assertEquals(Codes.NO_SPACE, assertThrows(NamatException::class.java) { drafts.keep("a", "3", six) }.code)

        assertEquals("2", drafts.all().single().meta)
    }

    @Test
    fun aDocumentKeepsItsRefAndTheRegistrySurvives() {
        val file = File(folder.root, "registry.json")
        val first = Registry(file).remember("content://a/1", "a.pdf", lasting = false)
        val again = Registry(file).remember("content://a/1", "b.pdf", lasting = true)

        assertEquals(first.ref, again.ref)
        assertEquals("b.pdf", Registry(file).byRef(first.ref)!!.name)
        assertTrue(Registry(file).byRef(first.ref)!!.lasting)

        Registry(file).remove(first.ref)
        assertNull(Registry(file).byRef(first.ref))
    }

    @Test
    fun givesBackTheOldestPermissionsWhenTheSystemIsNearItsLimit() {
        val known = (1..130).map { Known("r$it", "u$it", "n", true, it.toLong()) }
        val held = known.map { it.uri }

        assertTrue(releasable(held.take(100), known, limit = 128).isEmpty())
        assertEquals((1..18).map { "u$it" }, releasable(held, known, limit = 128))
        // one the app no longer remembers goes first
        assertEquals("gone", releasable(held.take(112) + "gone", known, limit = 128).first())
    }

    private fun document(ref: String) = JSONObject().put("ref", ref).put("copy", "${ref}_1").put("name", "$ref.pdf")

    @Test
    fun whatWaitsIsGivenOnceToAPageAndAgainToTheNextUntilItWasRead() {
        val file = File(folder.root, "waiting.json")
        Waiting(file).add(listOf(document("a")), listOf("broken.pdf"))
        Waiting(file).add(listOf(document("b")))

        val page = Waiting(file)
        val (documents, failed) = page.take()
        assertEquals(listOf("a", "b"), documents.map { it.getString("ref") })
        assertEquals(listOf("broken.pdf"), failed)
        assertTrue(page.take().first.isEmpty())

        page.taken("a")
        assertEquals(setOf("b_1"), page.copies())
        // the page died before it read "b": the next one gets it
        assertEquals(listOf("b"), Waiting(file).take().first.map { it.getString("ref") })
        // and one that ended two pages is not offered a third time: the person is told its name
        val (none, told) = Waiting(file).take()
        assertTrue(none.isEmpty())
        assertEquals(listOf("b.pdf"), told)
        assertTrue(Waiting(file).copies().isEmpty())
        assertTrue(Waiting(file).take().second.isEmpty())
    }

    @Test
    fun whatWentToThePageAtOnceIsNotGivenToItAgain() {
        val waiting = Waiting(File(folder.root, "waiting.json"))
        waiting.add(listOf(document("a")))
        waiting.gave(listOf(document("a")))

        assertTrue(waiting.take().first.isEmpty())
        assertEquals(setOf("a_1"), waiting.copies())
    }

    @Test
    fun whatWentToThePageAtOnceAndWasNotReadIsGivenOnceMore() {
        val file = File(folder.root, "waiting.json")
        val first = Waiting(file)
        first.add(listOf(document("a")))
        first.gave(listOf(document("a")))

        assertEquals(1, Waiting(file).take().first.size)
        assertEquals(listOf("a.pdf"), Waiting(file).take().second)
    }

    @Test
    fun keptTextsAreReplacedRemovedAndLimited() {
        val kept = Kept(File(folder.root, "kept"))
        assertNull(kept.get("signature/1"))
        kept.put("signature/1", "one")
        kept.put("signature/1", "توقيع")
        assertEquals("توقيع", Kept(File(folder.root, "kept")).get("signature/1"))
        assertThrows(NamatException::class.java) { kept.put("big", "x".repeat(1024 * 1024 + 1)) }

        kept.put("signature/1", null)
        kept.put("never there", null)
        assertNull(kept.get("signature/1"))
    }

    @Test
    fun namesAreMadeSafeForTheFileSystem() {
        assertEquals("_etc_passwd", safeName("../etc/passwd"))
        assertEquals("document.pdf", safeName("..."))
        val long = safeName("ملف".repeat(80) + ".pdf")
        assertTrue(long.toByteArray().size <= 200)
        assertTrue(long.endsWith(".pdf"))
    }
}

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
        val drafts = Drafts(folder.newFolder())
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

    @Test
    fun whatWaitsIsGivenOutOnce() {
        val file = File(folder.root, "waiting.json")
        Waiting(file).add(listOf(JSONObject().put("ref", "a")), listOf("broken.pdf"))
        Waiting(file).add(listOf(JSONObject().put("ref", "b")), emptyList())

        val (documents, failed) = Waiting(file).take()

        assertEquals(2, documents.length())
        assertEquals("broken.pdf", failed.getString(0))
        assertEquals(0, Waiting(file).take().first.length())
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
